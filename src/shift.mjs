// Night shift loop. Each pass: Scout scans (SonarQube Cloud when connected,
// local scanner otherwise) -> Omega crew triages -> Surgeon hands the fix to
// Tirion (mechanical safe-fixes only when Tirion is not configured, logged
// as such) -> Gatekeeper runs target tests -> checkpoint -> repeat.
// State is saved after every issue: kill it, restart it, nothing repeats.
import { cpSync, existsSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { scanTarget, applySafeFix } from "./scanner.mjs";
import { sonarConfigured, fetchSonarIssues, fetchQualityGate } from "./sonar.mjs";
import { tirionConfigured, tirionFix } from "./tirion.mjs";
import { buildCrew, runCrewPass } from "./crew.mjs";
import { loadState, saveState, logEvent } from "./state.mjs";
import { buildReport, renderMarkdown, renderHtml } from "./report.mjs";

const run = promisify(execFile);
const args = Object.fromEntries(
  process.argv.slice(2).join(" ").match(/--[\w-]+ [^ ]+/g)?.map((s) => {
    const [k, v] = s.split(" ");
    return [k.slice(2), v];
  }) || [],
);
const TARGET = args.target || "sample-service";
const WORK = "runs/target-work";
const PASSES = Number(args.passes || 24);
const INTERVAL = Number(args["interval-ms"] || 15 * 60 * 1000);
const STATE = "runs/state.json";
const LOG = "runs/shift.jsonl";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gateCheck() {
  if (sonarConfigured()) {
    try { return `sonarqube:${await fetchQualityGate()}`; }
    catch (e) { return `sonarqube:error:${e.message}`; }
  }
  try {
    await run("node", ["--test", `${WORK}/test/*.test.mjs`], { timeout: 120000 });
    return "target-tests:pass";
  } catch {
    return "target-tests:fail";
  }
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

async function main() {
  if (!existsSync(WORK)) cpSync(TARGET, WORK, { recursive: true });
  const state = loadState(STATE);
  const crew = buildCrew();
  logEvent(LOG, { event: "shift_start", target: TARGET, resumed: state.passes > 0,
    sonar: sonarConfigured(), tirion: tirionConfigured(), model: process.env.OMEGA_MODEL || "echo" });

  for (let pass = 0; pass < PASSES; pass++) {
    state.passes += 1;
    const issues = sonarConfigured() ? await fetchSonarIssues() : scanTarget(WORK);
    if (state.baseline === null) state.baseline = issues.length;
    const open = issues.filter((i) => !state.done[i.key] && !state.failed[i.key]);
    logEvent(LOG, { event: "pass_start", pass: state.passes, open: open.length, total: issues.length });
    process.stdout.write(`[pass ${state.passes}] ${open.length} open issues\n`);

    const crewLog = await runCrewPass(crew, {
      repo: TARGET,
      findings: open.slice(0, 10).map((i) => `${i.rule} ${i.file}:${i.line}`).join("; ") || "none",
      evidence: `open=${open.length} done=${Object.keys(state.done).length}`,
    });
    logEvent(LOG, { event: "crew_pass", tasks: crewLog });

    for (const stale of open) {
      const fresh = sonarConfigured() ? stale
        : scanTarget(WORK).find((i) => i.rule === stale.rule && i.file === stale.file
            && i.snippet === stale.snippet && !state.done[i.key]);
      const issue = fresh || stale;
      try {
        if (!fresh && !sonarConfigured()) throw new Error("already gone on rescan");
        const how = await fixOne(issue, state);
        const gate = await gateCheck();
        if (gate.endsWith(":fail")) throw new Error(`gate failed (${gate})`);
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
    if (pass < PASSES - 1) await sleep(INTERVAL);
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
