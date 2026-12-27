/**
 * Multi-provider LLM wrapper: Groq first, Gemini backup.
 * - Never throws into the live loop; returns null on failure or missing keys.
 * - Respects per-call timeout (default 4s).
 * - On HTTP 429, puts that provider on a temporary cooldown.
 */
export function createLlmClient({
  groqApiKey = '',
  groqModel = 'openai/gpt-oss-20b',
  geminiApiKey = '',
  geminiModel = '',
  fetchImpl = globalThis.fetch,
  cooldownMs = 30000,
} = {}) {
  const cooldownUntil = { groq: 0, gemini: 0 };

  function isAvailable(provider) {
    if (Date.now() < cooldownUntil[provider]) return false;
    if (provider === 'groq') return Boolean(groqApiKey);
    if (provider === 'gemini') return Boolean(geminiApiKey && geminiModel);
    return false;
  }

  async function callGroq({ system, user, timeoutMs = 4000, maxTokens = 250, json = false }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const body = {
        model: groqModel,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          { role: 'user', content: user },
        ],
        max_tokens: maxTokens,
        temperature: 0.3,
      };
      if (json) {
        body.response_format = { type: 'json_object' };
      }
      if (groqModel.includes('gpt-oss')) {
        body.reasoning_effort = 'low';
      }

      const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqApiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (res.status === 429) {
        cooldownUntil.groq = Date.now() + cooldownMs;
        return null;
      }
      if (!res.ok) return null;
      const data = await res.json();
      return data?.choices?.[0]?.message?.content?.trim() || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function callGemini({ system, user, timeoutMs = 4000, maxTokens = 250, json = false }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        geminiModel
      )}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;

      const body = {
        contents: [
          {
            role: 'user',
            parts: [{ text: system ? `${system}\n\n${user}` : user }],
          },
        ],
        generationConfig: {
          maxOutputTokens: maxTokens,
          temperature: 0.3,
          ...(json ? { responseMimeType: 'application/json' } : {}),
        },
      };

      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (res.status === 429) {
        cooldownUntil.gemini = Date.now() + cooldownMs;
        return null;
      }
      if (!res.ok) return null;
      const data = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function generate(options) {
    if (isAvailable('groq')) {
      const out = await callGroq(options);
      if (out) return out;
    }
    if (isAvailable('gemini')) {
      const out = await callGemini(options);
      if (out) return out;
    }
    return null;
  }

  return {
    generate,
    hasAnyProvider: () => isAvailable('groq') || isAvailable('gemini'),
  };
}

