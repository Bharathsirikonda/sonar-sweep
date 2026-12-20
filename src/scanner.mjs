// Local debt scanner. When SonarQube Cloud is connected, src/sonar.mjs
// replaces this source with real SonarQube issues; the shape is identical.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export const RULES = [
  { id: "javascript:S3504", name: "var should be let/const", severity: "MINOR", safeFix: "var-to-let", pattern: /^\s*var\s+/ },
  { id: "javascript:S106", name: "console.log left in code", severity: "MINOR", safeFix: "drop-console", pattern: /console\.log\(/ },
  { id: "javascript:S1481", name: "unused local variable", severity: "MAJOR", safeFix: null, pattern: null },
  { id: "javascript:S1135", name: "TODO comment", severity: "INFO", safeFix: null, pattern: /\/\/\s*TODO/ },
  { id: "javascript:S125", name: "commented-out code", severity: "MAJOR", safeFix: null, pattern: /^\s*\/\/\s*(const|let|return|if|for)\b.*[;{]\s*$/ },
];

function jsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...jsFiles(full));
    else if (/\.(mjs|js)$/.test(entry)) out.push(full);
  }
  return out;
}

export function scanFile(root, file) {
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  const issues = [];
  const declared = new Map();
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      if (rule.pattern && rule.pattern.test(line)) {
        issues.push(makeIssue(root, file, i + 1, rule, line.trim()));
      }
    }
    const decl = line.match(/^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/);
    if (decl) declared.set(decl[1], i + 1);
  });
  for (const [name, lineNo] of declared) {
    const uses = (text.match(new RegExp(`\\b${name}\\b`, "g")) || []).length;
    if (uses <= 1) {
      const rule = RULES.find((r) => r.id === "javascript:S1481");
      issues.push(makeIssue(root, file, lineNo, rule, name));
    }
  }
  return issues.sort((a, b) => a.line - b.line);
}

function makeIssue(root, file, line, rule, snippet) {
  const rel = relative(root, file);
  return {
    key: `${rule.id}:${rel}:${line}`,
    rule: rule.id,
    name: rule.name,
    severity: rule.severity,
    safeFix: rule.safeFix,
    file: rel,
    line,
    snippet: snippet.slice(0, 120),
    source: "local-scanner",
  };
}

export function scanTarget(targetDir) {
  return jsFiles(targetDir).flatMap((f) => scanFile(targetDir, f));
}

export function applySafeFix(targetDir, issue) {
  const file = join(targetDir, issue.file);
  const lines = readFileSync(file, "utf8").split("\n");
  const idx = issue.line - 1;
  if (idx < 0 || idx >= lines.length) return false;
  if (issue.safeFix === "var-to-let" && /^\s*var\s+/.test(lines[idx])) {
    lines[idx] = lines[idx].replace(/^(\s*)var\s+/, "$1let ");
  } else if (issue.safeFix === "drop-console" && /console\.log\(/.test(lines[idx])) {
    lines.splice(idx, 1);
  } else {
    return false;
  }
  return { file, content: lines.join("\n") };
}
