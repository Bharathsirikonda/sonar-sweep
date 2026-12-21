// Night shift loop. Each pass: Scout scans (SonarQube Cloud when connected,
// local scanner otherwise) -> Omega crew triages -> Surgeon hands the fix to
// Tirion (mechanical safe-fixes only when Tirion is not configured, logged
// as such) -> Gatekeeper runs target tests -> checkpoint -> repeat.
// State is saved after every issue: kill it, restart it, nothing repeats.
import { cpSync, existsSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { parseArgs } from "./args.mjs";
import { scanTarget, applySafeFix } from "./scanner.mjs";
import { sonarConfigured, fetchSonarIssues, fetchQualityGate } from "./sonar.mjs";
import { tirionConfigured, tirionFix } from "./tirion.mjs";
import { buildCrew, runCrewPass } from "./crew.mjs";
import { loadState, saveState, logEvent } from "./state.mjs";
import { buildReport, renderMarkdown, renderHtml } from "./report.mjs";

const run = promisify(execFile);

function handleFresh() {
  if (process.argv.includes("--fresh")) {
    const timestamp = new Date().toISOString().replace(/:/g, "-");
    const archiveDir = `runs/archive-${timestamp}`;
    let moved = false;
    for (const p of ["runs/state.json", "runs/shift.jsonl", "runs/target-work"]) {
      if (existsSync(p)) {
        if (!moved) {
          mkdirSync(archiveDir, { recursive: true });
          moved = true;
        }
        renameSync(p, `${archiveDir}/${p.split("/").pop()}`);
      }
    }
  }
}

handleFresh();

const args = parseArgs(process.argv.slice(2));
const TARGET = args.target || "sample-service";
const WORK = "runs/target-work";
const PASSES = Number(args.passes || 24);
const INTERVAL = Number(args["interval-ms"] || 15 * 60 * 1000);
const STATE = "runs/state.json";
const LOG = "runs/shift.jsonl";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gateCheck() {
  let testResult = "target-tests:pass";
  try {
    await run("node", ["--test", `${WORK}/test/*.test.mjs`], { timeout: 120000 });
  } catch {
    testResult = "target-tests:fail";
  }

  if (sonarConfigured()) {
    try {
      const gate = await fetchQualityGate();
      return `${testResult}+sonarqube:${gate}`;
    } catch (e) {
      return `${testResult}+sonarqube:error:${e.message}`;
    }
  }
  return testResult;
}

async function fixOne(issue, state) {
  if (tirionConfigured()) {
    const r = await tirionFix(issue, WORK);
    return `Tirion headless fix (${r.events} events)`;
  }
  if (issue.safeFix) {
    const patch = applySafeFix(WORK, issue);
    if (patch) {
      writeFileSync(patch.file, patch.content);
      return `mechanical safe-fix (${issue.safeFix}); Tirion not configured yet`;
    }
  }
  throw new Error("needs Tirion: no safe mechanical fix for this rule");
}

async function heartbeatSleep(intervalMs, pass) {
  let remaining = intervalMs;
  const slice = 60 * 1000;
  while (remaining > 0) {
    const sleepTime = Math.min(remaining, slice);
    await sleep(sleepTime);
    remaining -= sleepTime;
    logEvent(LOG, { event: "heartbeat", pass, nextPassInMs: remaining });
    if (remaining <= 0) break;
  }
}

async function main() {
  if (!existsSync(WORK)) cpSync(TARGET, WORK, { recursive: true });
  const state = loadState(STATE);
  if (tirionConfigured()) {
    for (const [key, entry] of Object.entries(state.failed)) {
      if (entry.why && /needs Tirion|Tirion not configured|Command failed: .*tirion|Tirion fix failed/.test(entry.why)) {
        delete state.failed[key];
      }
    }
  }
  const crew = buildCrew();
  logEvent(LOG, { event: "shift_start", target: TARGET, resumed: state.passes > 0,
    sonar: sonarConfigured(), tirion: tirionConfigured(), model: process.env.OMEGA_MODEL || "echo" });

  for (let pass = 0; pass < PASSES; pass++) {
    state.passes += 1;
    if (tirionConfigured()) {
      for (const [key, entry] of Object.entries(state.failed)) {
        if (entry.why && /needs Tirion|Tirion not configured|Command failed: .*tirion|Tirion fix failed/.test(entry.why)) {
          delete state.failed[key];
        }
      }
    }
    const issues = (process.env.SONAR_ISSUES === "1" && sonarConfigured()) ? await fetchSonarIssues() : scanTarget(WORK);
    if (sonarConfigured()) {
      try {
        const gate = await fetchQualityGate();
        const openIssuesCount = (await fetchSonarIssues()).length;
        logEvent(LOG, { event: "sonar_snapshot", gate, open: openIssuesCount });
      } catch (e) {
        logEvent(LOG, { event: "sonar_snapshot_error", error: e.message });
      }
    }
    if (state.baseline === null) state.baseline = issues.length;
    const open = issues.filter((i) => !state.done[i.key] && !state.failed[i.key]);
    logEvent(LOG, { event: "pass_start", pass: state.passes, open: open.length, total: issues.length });
    process.stdout.write(`[pass ${state.passes}] ${open.length} open issues\n`);

    let sonarqubeGateForEvidence = "";
    if (sonarConfigured()) {
      try {
        sonarqubeGateForEvidence = await fetchQualityGate();
      } catch {}
    }
    // Crew is advisory; a transient model outage must never kill the shift.
    // Retry with backoff, then log the failure honestly and continue to the
    // Tirion fixes (deterministic tests + SonarQube gate do the verifying).
    let crewLog = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        crewLog = await runCrewPass(crew, {
          repo: TARGET,
          findings: open.slice(0, 10).map((i) => `${i.rule} ${i.file}:${i.line}`).join("; ") || "none",
          evidence: `open=${open.length} done=${Object.keys(state.done).length}${sonarqubeGateForEvidence ? `, sonarqube_gate=${sonarqubeGateForEvidence}` : ""}`,
        });
        break;
      } catch (e) {
        logEvent(LOG, { event: "crew_pass_error", pass: state.passes, attempt, error: e.message });
        process.stdout.write(`  crew pass failed (attempt ${attempt}): ${e.message}\n`);
        if (attempt < 3) await sleep(attempt * 30000);
      }
    }
    logEvent(LOG, { event: "crew_pass", tasks: crewLog });

    for (const stale of open) {
      const fresh = (process.env.SONAR_ISSUES === "1" && sonarConfigured()) ? stale
        : scanTarget(WORK).find((i) => i.rule === stale.rule && i.file === stale.file
            && i.snippet === stale.snippet && !state.done[i.key]);
      const issue = fresh || stale;
      try {
        if (!fresh && !(process.env.SONAR_ISSUES === "1" && sonarConfigured())) throw new Error("already gone on rescan");
        const how = await fixOne(issue, state);
        const gate = await gateCheck();
        const hasFail = gate.includes("target-tests:fail") || gate.includes("sonarqube:ERROR");
        if (hasFail) throw new Error(`gate failed (${gate})`);
        state.done[issue.key] = { ...issue, how: `${how}; gate ${gate}`, at: new Date().toISOString() };
        logEvent(LOG, { event: "issue_fixed", key: issue.key, how, gate });
        process.stdout.write(`  fixed ${issue.rule} ${issue.file}:${issue.line}\n`);
      } catch (e) {
        state.failed[issue.key] = { ...issue, why: e.message, at: new Date().toISOString() };
        logEvent(LOG, { event: "issue_deferred", key: issue.key, why: e.message });
        process.stdout.write(`  deferred ${issue.rule} ${issue.file}:${issue.line} — ${e.message}\n`);
      }
      saveState(STATE, state); // checkpoint after EVERY issue
      if (process.env.PAUSE_FOR_DRILL === "1") {
        logEvent(LOG, { event: "drill_pause", next: "restart me" });
        process.stdout.write("DRILL: kill me now, then restart — finished work will not repeat.\n");
        await sleep(30000);
      }
    }
    saveState(STATE, state);
    if (pass < PASSES - 1) await heartbeatSleep(INTERVAL, state.passes);
  }

  const report = buildReport(state, LOG);
  writeFileSync("runs/morning-report.md", renderMarkdown(report));
  writeFileSync("runs/morning-report.html", renderHtml(report));
  logEvent(LOG, { event: "shift_end", done: Object.keys(state.done).length,
    failed: Object.keys(state.failed).length });
  process.stdout.write("Shift complete. Morning report: runs/morning-report.html\n");
}

main().catch((e) => {
  logEvent(LOG, { event: "shift_error", error: e.message });
  process.stderr.write(`shift failed: ${e.message}\n`);
  process.exitCode = 1;
});
