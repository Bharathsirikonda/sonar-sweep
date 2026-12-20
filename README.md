# 🌙 Sonar Sweep — Tech Debt Night Crew

**Your SonarQube backlog, cleared while you sleep — and nothing ships until the gate is green.**

Every team has a SonarQube dashboard full of "we'll fix it later" issues.
Later never comes. Sonar Sweep is a small crew of AI agents that takes the
night shift: it reads your open SonarQube issues, picks the safe ones,
hands every code change to **Tirion** (Sonar's coding agent), verifies with
tests + the SonarQube quality gate, and leaves you a morning report you'd
actually open.

Built for the **WeMakeDevs Night Shift hackathon** (17–23 Dec 2026):
built with Tirion, run on **Omega** (Future AGI), gated by SonarQube.

## The crew

| Agent | Job |
|---|---|
| 🔭 **Scout** | Reads open issues from SonarQube Cloud (local scanner fallback), triages safest-first |
| 🩺 **Surgeon** | Briefs Tirion headlessly (`tirion --prompt --format jsonl`), one issue at a time |
| 🛡️ **Gatekeeper** | Tests green + quality gate passing, or it doesn't ship. No exceptions |
| ☀️ **Reporter** | Writes the morning report — honest about what it *didn't* force |

## Architecture

```mermaid
flowchart LR
  SQ[SonarQube Cloud<br/>open issues + gate] --> Scout
  subgraph Omega crew
    Scout --> Surgeon --> Gatekeeper --> Reporter
  end
  Surgeon -->|tirion --prompt| Tirion[Tirion<br/>Sonar coding agent]
  Tirion -->|patch| Gatekeeper
  Gatekeeper -->|gate check| SQ
  Reporter --> Report[Morning report<br/>HTML + Markdown]
  State[(Checkpoint state<br/>atomic, per-issue)] -.-> Scout
```

**Pull-the-plug proof:** state is checkpointed to disk after *every* issue
(tmp-file + atomic rename). Kill the process mid-shift, restart it, and
finished work is never repeated — the log shows exactly where it resumed.

## Measured outcome (demo patient)

`sample-service/` is seeded with 13 Sonar-style issues. One shift:
**13 → 5 issues, 8 fixed & test-verified, 5 honestly deferred** to Tirion
(unused vars, TODOs, commented-out code — judgement calls, not codemods),
~200 maintainer-minutes saved (est. 25 min/issue).

## Run it

```bash
npm install
npm run demo        # 3 passes against sample-service, offline echo model
npm test
# Real night shift (6h+, pass every 15 min):
OMEGA_MODEL=ollama:qwen2.5:3b TIRION_ENABLED=1 \
SONAR_TOKEN=... SONAR_PROJECT_KEY=... \
node src/shift.mjs --passes 24 --interval-ms 900000 --target /path/to/repo
```

- No keys? It still runs: Omega's echo provider + local scanner +
  mechanical safe-fixes, every substitution **labelled in the log**.
- With keys: real SonarQube issues in, Tirion fixes, gate verdict out.
- Pull-the-plug drill: `PAUSE_FOR_DRILL=1 npm run demo`, Ctrl+C, rerun.

## Morning report

`runs/morning-report.html` — debt before/after, what was fixed, what needs
a human and why, time saved, pull-the-plug evidence. Short and honest:
a report that admits what went wrong beats one that only shows wins.

## Stack

- **Tirion** by Sonar — builds the project; headless worker for fixes
- **Omega** by Future AGI (`@future-agi/omega-core`) — crew, handoffs, durability
- **SonarQube Cloud** — issue source + quality gate (free for public repos)
- Node.js ≥ 22.18 · MIT license
