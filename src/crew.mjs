// The Omega crew: four named agents handing work to each other.
// Scout finds debt, Surgeon briefs Tirion, Gatekeeper verifies,
// Reporter writes the morning handover. Model comes from OMEGA_MODEL;
// with no key set, Omega's offline echo provider keeps the pipeline honest
// and runnable (deterministic checks still do the real verification).
import {
  agent, createOmega, createProviderFromModel, defineCrew, EchoModelProvider,
} from "@future-agi/omega-core";
import { GeminiNativeProvider } from "./gemini-provider.mjs";

export function buildCrew(env = process.env) {
  const model = env.OMEGA_MODEL || "echo";
  let provider;
  if (model === "echo") {
    provider = new EchoModelProvider();
  } else if (model.startsWith("google:") || model.startsWith("gemini:")) {
    provider = new GeminiNativeProvider(model, env);
  } else {
    provider = createProviderFromModel(model);
  }
  const app = createOmega({
    providers: [provider],
    agents: [
      agent({ id: "scout", name: "Scout", model,
        instructions: "You find tech debt. Report only issues backed by scanner or SonarQube evidence, worst first." }),
      agent({ id: "surgeon", name: "Surgeon", model,
        instructions: "You brief Tirion, Sonar's coding agent, one issue at a time. Never propose a fix that changes behaviour." }),
      agent({ id: "gatekeeper", name: "Gatekeeper", model,
        instructions: "You verify: tests green and SonarQube quality gate passing, or the change does not ship. Say plainly what failed." }),
      agent({ id: "reporter", name: "Reporter", model,
        instructions: "You write the morning report: short, honest about failures, every claim tied to a log line." }),
    ],
  });
  return defineCrew({
    app,
    tasks: [
      { id: "triage", agent: "scout",
        description: "Triage these debt findings for {repo}, safest fix first: {findings}",
        expectedOutput: "Ordered list with one-line reason each." },
      { id: "brief", agent: "surgeon",
        description: "Write the Tirion fix brief for the top issue in {repo}.",
        expectedOutput: "One precise brief: rule, file, line, constraint.",
        context: ["triage"] },
      { id: "verdict", agent: "gatekeeper",
        description: "Give the ship/no-ship verdict for {repo} from the evidence: {evidence}",
        expectedOutput: "Verdict plus the evidence it rests on.",
        context: ["brief"] },
      { id: "handover", agent: "reporter",
        description: "Write the morning handover headline for {repo}.",
        expectedOutput: "Two sentences a tired maintainer will actually read.",
        context: ["verdict"] },
    ],
  });
}

export async function runCrewPass(crew, inputs) {
  const result = await crew.kickoff(inputs);
  return result.tasks.map((t) => ({
    task: t.id,
    agent: t.agentId,
    attempts: t.attempts,
    output: String(t.output ?? "").slice(0, 300),
  }));
}
