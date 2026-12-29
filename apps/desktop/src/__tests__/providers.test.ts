import { describe, expect, it, vi } from "vitest";
import { AnthropicProvider, createProvider, OllamaProvider, OpenAIProvider } from "../core/providers";
import type { FetchLike, LLMRequest, Settings } from "../core/types";

function recordingFetch(status = 200, body: unknown = null): FetchLike & {
  calls: { url: string; init?: Record<string, unknown> }[];
} {
  const calls: { url: string; init?: Record<string, unknown> }[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status < 400,
      status,
      text: async () =>
        typeof body === "string"
          ? body
          : JSON.stringify({
              choices: [{ message: { content: "ai reply" } }],
              content: [{ type: "text", text: "ai reply" }],
            }),
    };
  };
  return Object.assign(fn, { calls });
}

const settings: Settings = {
  provider: "openai",
  model: "test-model",
  apiKey: "sk-test",
  baseUrl: "",
  maxSteps: 4,
  customTools: [],
  shellEnabled: true,
};

const request: LLMRequest = {
  system: "sys",
  tools: [{ name: "t", description: "d", parameters: { type: "object", properties: {} } }],
  messages: [{ role: "user", content: "hello" }],
};

describe("providers", () => {
  it("OpenAI sends auth header and returns content", async () => {
    const f = recordingFetch();
    const p = new OpenAIProvider(settings, f);
    const out = await p.complete(request);
    expect(out).toBe("ai reply");
    expect(f.calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect((f.calls[0].init?.headers as Record<string, string>)["Authorization"]).toBe(
      "Bearer sk-test"
    );
    const body = JSON.parse(f.calls[0].init?.body as string);
    expect(body.model).toBe("test-model");
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[0].content).toContain("t");
  });

  it("honors baseUrl override", async () => {
    const f = recordingFetch();
    await new OpenAIProvider({ ...settings, baseUrl: "http://localhost:1234/v1" }, f).complete(
      request
    );
    expect(f.calls[0].url).toBe("http://localhost:1234/v1/chat/completions");
  });

  it("Anthropic sends x-api-key and maps roles", async () => {
    const f = recordingFetch();
    const out = await new AnthropicProvider(settings, f).complete(request);
    expect(out).toBe("ai reply");
    expect(f.calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    const headers = f.calls[0].init?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-test");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(f.calls[0].init?.body as string);
    expect(body.messages[0].role).toBe("user");
  });

  it("surfaces HTTP errors with status and body", async () => {
    const f = recordingFetch(401, '{"error":"bad key"}');
    await expect(
      new OpenAIProvider(settings, f).complete(request)
    ).rejects.toThrow(/401.*bad key/);
  });

  it("Ollama works without an API key", async () => {
    const f = recordingFetch();
    const p = new OllamaProvider({ ...settings, provider: "ollama", apiKey: "" }, f);
    await p.complete(request);
    expect(f.calls[0].url).toBe("http://localhost:11434/v1/chat/completions");
    const headers = f.calls[0].init?.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer ollama");
  });

  it("factory returns the right provider", () => {
    const f = vi.fn() as unknown as FetchLike;
    expect(createProvider(settings, f)).toBeInstanceOf(OpenAIProvider);
    expect(createProvider({ ...settings, provider: "anthropic" }, f)).toBeInstanceOf(
      AnthropicProvider
    );
    expect(createProvider({ ...settings, provider: "ollama" }, f)).toBeInstanceOf(OllamaProvider);
  });
});
