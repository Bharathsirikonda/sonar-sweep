// Checkpointed shift state: atomic write (tmp + rename) after every step,
// so a kill at 3 AM loses nothing already finished. Completed issue keys
// are never re-attempted after a restart — that is the pull-the-plug proof.
import { existsSync, readFileSync, renameSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function loadState(path) {
  if (!existsSync(path)) {
    return { startedAt: new Date().toISOString(), passes: 0, done: {}, failed: {}, baseline: null };
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

export function saveState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, path);
}

export function logEvent(logPath, event) {
  mkdirSync(dirname(logPath), { recursive: true });
  appendFileSync(logPath, JSON.stringify({ ts: new Date().toISOString(), ...event }) + "\n");
}
