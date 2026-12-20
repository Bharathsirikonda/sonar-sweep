// Morning report: the handover a maintainer actually opens.
// Markdown + a self-contained HTML page. Honest about failures by design.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

export function buildReport(state, logPath) {
  const events = existsSync(logPath)
    ? readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
  const done = Object.values(state.done);
  const failed = Object.values(state.failed);
  const first = events[0]?.ts || state.startedAt;
  const last = events.at(-1)?.ts || state.startedAt;
  const hours = Math.max(0, (Date.parse(last) - Date.parse(first)) / 3.6e6);
  const savedMins = done.length * 25; // triage+fix+review estimate per issue
  const baseline = state.baseline ?? done.length + failed.length;
  const remaining = Math.max(0, baseline - done.length);
  return { done, failed, events, first, last, hours, savedMins, baseline, remaining };
}

export function renderMarkdown(r) {
  const lines = [
    `# 🌙 Morning report — Sonar Sweep night crew`,
    ``,
    `**Shift:** ${r.first} → ${r.last} (${r.hours.toFixed(2)}h unattended)`,
    `**Debt:** ${r.baseline} issues at clock-in → **${r.remaining} remaining**`,
    `**Fixed & verified:** ${r.done.length} · **Needs a human:** ${r.failed.length}`,
    `**Maintainer time saved (est.):** ~${r.savedMins} minutes`,
    ``,
    `## ✅ Fixed while you slept`,
    ...(r.done.length ? r.done.map((d) => `- \`${d.rule}\` ${d.file}:${d.line} — ${d.how}`) : ["- Nothing yet. The crew is honest about that."]),
    ``,
    `## ⚠️ Needs your eyes (we did not force these)`,
    ...(r.failed.length ? r.failed.map((f) => `- \`${f.rule}\` ${f.file}:${f.line} — ${f.why}`) : ["- Nothing. Clean night."]),
    ``,
    `## 🔌 Pull-the-plug proof`,
    `Every finished issue is checkpointed to disk before the next starts.`,
    `Kill this process mid-shift and restart it: finished work is never repeated.`,
    `Evidence: ${r.events.length} timestamped events in the run log.`,
    ``,
    `*Built with Tirion (Sonar) · Run on Omega (Future AGI) · Gated by SonarQube*`,
  ];
  return lines.join("\n") + "\n";
}

export function renderHtml(r) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const row = (d, mark) => `<li>${mark} <code>${esc(d.rule)}</code> ${esc(d.file)}:${d.line} — ${esc(d.how || d.why || "")}</li>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Morning report — Sonar Sweep</title>
<style>body{font-family:system-ui;background:#0b1020;color:#e8ecf8;max-width:760px;margin:40px auto;padding:0 20px}
h1{font-size:28px}.card{background:#141b33;border:1px solid #26315c;border-radius:14px;padding:18px 22px;margin:16px 0}
.big{font-size:40px;font-weight:700}.grid{display:flex;gap:16px;flex-wrap:wrap}.grid .card{flex:1;min-width:150px;text-align:center}
code{color:#ffd479}li{margin:6px 0}.muted{color:#9aa7c7}</style></head><body>
<h1>🌙 Morning report — Sonar Sweep night crew</h1>
<p class="muted">Shift ${esc(r.first)} → ${esc(r.last)} · ${r.hours.toFixed(2)}h unattended</p>
<div class="grid">
<div class="card"><div class="big">${r.baseline} → ${r.remaining}</div>issues</div>
<div class="card"><div class="big">${r.done.length}</div>fixed &amp; verified</div>
<div class="card"><div class="big">${r.failed.length}</div>needs a human</div>
<div class="card"><div class="big">~${r.savedMins}m</div>saved (est.)</div>
</div>
<div class="card"><h2>✅ Fixed while you slept</h2><ul>${r.done.map((d) => row(d, "✅")).join("") || "<li>Nothing yet — honestly.</li>"}</ul></div>
<div class="card"><h2>⚠️ Needs your eyes</h2><ul>${r.failed.map((f) => row(f, "⚠️")).join("") || "<li>Nothing. Clean night.</li>"}</ul></div>
<div class="card"><h2>🔌 Pull-the-plug proof</h2>
<p>Every finished issue is checkpointed before the next starts. Kill it mid-shift, restart, and finished work is never repeated. ${r.events.length} timestamped events in the run log.</p>
<p class="muted">Built with Tirion (Sonar) · Run on Omega (Future AGI) · Gated by SonarQube</p></div>
</body></html>`;
}

if (process.argv[1]?.endsWith("report.mjs")) {
  const state = JSON.parse(readFileSync("runs/state.json", "utf8"));
  const r = buildReport(state, "runs/shift.jsonl");
  writeFileSync("runs/morning-report.md", renderMarkdown(r));
  writeFileSync("runs/morning-report.html", renderHtml(r));
  process.stdout.write("Morning report written to runs/morning-report.md + .html\n");
}
