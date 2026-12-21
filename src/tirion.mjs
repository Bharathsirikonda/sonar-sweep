// Tirion headless worker: Omega hands every code change to Tirion via
// `tirion --prompt ... --format jsonl` (Omega cookbook recipe 52 pattern).
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import { join } from "node:path";

const run = promisify(execFile);

export function tirionConfigured(env = process.env) {
  return env.TIRION_ENABLED === "1";
}

export async function tirionFix(issue, targetDir, env = process.env) {
  const defaultBin = join(homedir(), ".local", "bin", "tirion");
  const bin = env.TIRION_BIN || (existsSync(defaultBin) ? defaultBin : "tirion");
  const prompt = [
    `Fix exactly one SonarQube issue and nothing else.`,
    `Rule: ${issue.rule} (${issue.name})`,
    `File: ${issue.file}, line ${issue.line}: ${issue.snippet}`,
    `Keep behaviour identical, run the tests, and stop if the fix is not safe.`,
    `Work only inside the current directory; never edit files outside it.`,
    `Do not run git add or git commit; leave the change uncommitted.`,
  ].join("\n");
  const { stdout } = await run(
    bin,
    ["--cd", targetDir, "--mode", "build", "--access", "workspace",
     "--prompt", prompt, "--format", "jsonl",
     "--prompt-permission-mode", "allow-and-record"],
    { timeout: 10 * 60 * 1000, maxBuffer: 16 * 1024 * 1024, env },
  );
  const events = stdout.split("\n").filter(Boolean).length;
  return { events, tail: stdout.slice(-500) };
}
