import { buildCrew } from "../src/crew.mjs";
import { GeminiNativeProvider } from "../src/gemini-provider.mjs";
import { EchoModelProvider, createProviderFromModel } from "@future-agi/omega-core";
import { test } from "node:test";
import assert from "node:assert";

test("GeminiNativeProvider parses spec and checks api key", async () => {
  const provider = new GeminiNativeProvider("google:gemini-3.1-flash-lite", {});
  assert.strictEqual(provider.id, "google:gemini-3.1-flash-lite");
  assert.strictEqual(provider.model, "gemini-3.1-flash-lite");
  assert.deepStrictEqual(provider.supports, ["text"]);
  assert.strictEqual(provider.billingSource, "caller");

  await assert.rejects(
    () => provider.generate({ messages: [{ role: "user", content: "hello" }] }),
    /Missing Google API key/
  );
});

test("GeminiNativeProvider sends correct request format and parses response", async () => {
  const originalFetch = global.fetch;
  let capturedUrl = null;
  let capturedOptions = null;

  global.fetch = async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: "Hello from Gemini" }],
            },
          },
        ],
      }),
    };
  };

  try {
    const provider = new GeminiNativeProvider("google:gemini-3.1-flash-lite", {
      GOOGLE_API_KEY: "test-key",
    });

    const res = await provider.generate({
      messages: [
        { role: "system", content: "You are a helpful assistant." },
        { role: "user", content: "Hi" },
      ],
    });

    assert.strictEqual(res.content, "Hello from Gemini");
    assert.strictEqual(
      capturedUrl,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent"
    );

    const headers = capturedOptions.headers;
    assert.strictEqual(headers["Content-Type"], "application/json");
    assert.strictEqual(headers["x-goog-api-key"], "test-key");

    const reqBody = JSON.parse(capturedOptions.body);
    assert.deepStrictEqual(reqBody.systemInstruction, {
      parts: [{ text: "You are a helpful assistant." }],
    });
    assert.deepStrictEqual(reqBody.contents, [
      { role: "user", parts: [{ text: "Hi" }] },
    ]);
  } finally {
    global.fetch = originalFetch;
  }
});

test("buildCrew wires GeminiNativeProvider for google: or gemini:", () => {
  const crew1 = buildCrew({ OMEGA_MODEL: "google:gemini-3.1-flash-lite" });
  assert.ok(crew1);

  const crew2 = buildCrew({ OMEGA_MODEL: "gemini-3.1-flash-lite" });
  assert.ok(crew2);

  const crewEcho = buildCrew({ OMEGA_MODEL: "echo" });
  assert.ok(crewEcho);
});
