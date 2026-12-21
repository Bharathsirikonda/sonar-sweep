// SonarQube Cloud client. Used when SONAR_TOKEN + SONAR_PROJECT_KEY are set;
// otherwise the crew falls back to the local scanner and says so in the log.
const BASE = "https://sonarcloud.io";

export function sonarConfigured(env = process.env) {
  return Boolean(env.SONAR_PROJECT_KEY);
}

async function sonarGet(path, env) {
  const headers = {};
  if (env.SONAR_TOKEN) {
    const auth = Buffer.from(`${env.SONAR_TOKEN}:`).toString("base64");
    headers.Authorization = `Basic ${auth}`;
  }
  const res = await fetch(`${BASE}${path}`, { headers });
  if (!res.ok) throw new Error(`SonarQube ${path} -> HTTP ${res.status}`);
  return res.json();
}

export async function fetchSonarIssues(env = process.env) {
  const q = new URLSearchParams({
    componentKeys: env.SONAR_PROJECT_KEY,
    resolved: "false",
    ps: "100",
  });
  const data = await sonarGet(`/api/issues/search?${q}`, env);
  return (data.issues || []).map((i) => ({
    key: i.key,
    rule: i.rule,
    name: i.message,
    severity: i.severity,
    safeFix: null, // real Sonar issues always go to Tirion, never a codemod
    file: (i.component || "").split(":").pop(),
    line: i.line || 0,
    snippet: i.message,
    source: "sonarqube-cloud",
  }));
}

export async function fetchQualityGate(env = process.env) {
  const q = new URLSearchParams({ projectKey: env.SONAR_PROJECT_KEY });
  const data = await sonarGet(`/api/qualitygates/project_status?${q}`, env);
  return data.projectStatus?.status || "UNKNOWN";
}
