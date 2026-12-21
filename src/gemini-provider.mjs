export class GeminiNativeProvider {
  constructor(modelSpec, env = process.env) {
    this.id = modelSpec;
    const idx = modelSpec.indexOf(':');
    this.model = idx !== -1 ? modelSpec.slice(idx + 1) : modelSpec;
    this.supports = ['text'];
    this.billingSource = 'caller';
    this.env = env;
  }

  async generate(request) {
    const apiKey = this.env.GOOGLE_API_KEY || this.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("Missing Google API key: set GOOGLE_API_KEY or GEMINI_API_KEY");
    }

    const messages = request.messages || [];
    let systemInstruction = undefined;
    const contents = [];

    for (const msg of messages) {
      let text = '';
      if (typeof msg.content === 'string') {
        text = msg.content;
      } else if (Array.isArray(msg.content)) {
        text = msg.content
          .map((part) => (typeof part === 'string' ? part : (part.text || '')))
          .join('');
      }

      if (msg.role === 'system') {
        if (!systemInstruction) {
          systemInstruction = { parts: [] };
        }
        systemInstruction.parts.push({ text });
      } else {
        const role = msg.role === 'assistant' ? 'model' : 'user';
        contents.push({
          role,
          parts: [{ text }],
        });
      }
    }

    const body = {
      contents,
      generationConfig: {
        maxOutputTokens: request.maxOutputTokens || 1024,
        temperature: 0.2,
      },
    };

    if (systemInstruction) {
      body.systemInstruction = systemInstruction;
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;

    const backoffs = [2000, 5000];
    let lastError = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(body),
        });

        if (response.status === 429 || response.status === 503) {
          if (attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, backoffs[attempt]));
            continue;
          }
        }

        if (!response.ok) {
          const errText = await response.text();
          const excerpt = errText.slice(0, 300);
          throw new Error(`Gemini API error status ${response.status}: ${excerpt}`);
        }

        const data = await response.json();
        const candidate = data.candidates?.[0];
        const parts = candidate?.content?.parts;
        if (!parts || !Array.isArray(parts)) {
          throw new Error("Gemini response missing candidate text parts");
        }

        const joinedText = parts.map((p) => p.text || '').join('');
        if (!joinedText && candidate?.finishReason && candidate.finishReason !== 'STOP') {
          throw new Error(`Gemini generation stopped with reason: ${candidate.finishReason}`);
        }

        return { content: joinedText };
      } catch (err) {
        lastError = err;
        const retryable = err.message.includes('status 429') || err.message.includes('status 503');
        if (!retryable) throw err;
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, backoffs[attempt]));
          continue;
        }
        throw lastError;
      }
    }

    throw lastError || new Error("Failed to generate content from Gemini API");
  }
}
