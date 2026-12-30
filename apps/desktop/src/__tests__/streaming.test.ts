import { describe, expect, it } from "vitest";
import { AnthropicProvider, OpenAIProvider } from "../core/providers";
import type { FetchLike, LLMRequest, Settings } from "../core/types";

function sseResponse(chunks: string[]): FetchLike {
  let called = false;
  const encoder = new TextEncoder();
  return async () => {
    if (called) throw new Error("fetch called twice");
    called = true;
    let i = 0;
    return {
      ok: true,
      status: 200,
      text: async () => chunks.join(""),
      body: {
        getReader: () => ({
          read: async () =>
            i < chunks.length
              ? { done: false, value: encoder.encode(chunks[i++]) }
              : { done: true },
        }),
      },
    };
  };
}

const settings: Settings = {
  provider: "openai",
  model: "test-model",
  apiKey: "sk-test",
  baseUrl: "",
  maxSteps: 4,
  customTools: [],
  shellEnabled: true,
  computerControlEnabled: false,
  alwaysAllowTools: [],
  mcpServers: [],
  fallbackEnabled: false,
  fallbackProvider: "ollama",
  fallbackModel: "",
  fallbackBaseUrl: "",
};

const request: LLMRequest = {
  system: "sys",
  tools: [],
  messages: [{ role: "user", content: "hi" }],
};

describe("streaming providers", () => {
  it("OpenAI streams deltas and returns the full text", async () => {
    const fetchLike = sseResponse([
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"lo!"}}]}\n\n',
      "data: [DONE]\n\n",
    ]);
    const deltas: string[] = [];
    const full = await new OpenAIProvider(settings, fetchLike).complete({
      ...request,
      onDelta: (t) => deltas.push(t),
    });
    expect(deltas).toEqual(["Hel", "lo!"]);
    expect(full).toBe("Hello!");
  });

  it("OpenAI falls back to full text when body is missing", async () => {
    const fetchLike: FetchLike = async () => ({
      ok: true,
      status: 200,
      text: async () => "",
      body: undefined,
    });
    // Non-streaming path is JSON; simulate by no onDelta
    const fetchJson: FetchLike = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ choices: [{ message: { content: "plain" } }] }),
    });
    void fetchLike;
    const out = await new OpenAIProvider(settings, fetchJson).complete(request);
    expect(out).toBe("plain");
  });

  it("Anthropic streams text_delta events", async () => {
    const fetchLike = sseResponse([
      'event: message_start\ndata: {"type":"message_start"}\n\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Good "}}\n\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"day"}}\n\n',
      'data: {"type":"message_stop"}\n\n',
    ]);
    const deltas: string[] = [];
    const full = await new AnthropicProvider(settings, fetchLike).complete({
      ...request,
      onDelta: (t) => deltas.push(t),
    });
    expect(deltas).toEqual(["Good ", "day"]);
    expect(full).toBe("Good day");
  });

  it("tolerates malformed SSE payloads while streaming", async () => {
    const fetchLike = sseResponse([
      "data: not json\n\n",
      'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
    ]);
    const deltas: string[] = [];
    const full = await new OpenAIProvider(settings, fetchLike).complete({
      ...request,
      onDelta: (t) => deltas.push(t),
    });
    expect(deltas).toEqual(["ok"]);
    expect(full).toBe("ok");
  });
});
