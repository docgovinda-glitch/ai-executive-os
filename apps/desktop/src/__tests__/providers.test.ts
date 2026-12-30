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

describe("native tool calling wire formats", () => {
  it("OpenAI sends native tools and parses tool_calls", async () => {
    const f = recordingFetch(200, null);
    const fNative = Object.assign(async () => {
      f("", undefined);
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: "call_9",
                      function: { name: "fs_read", arguments: '{"path":"a.md"}' },
                    },
                  ],
                },
              },
            ],
          }),
      };
    }, {}) as unknown as FetchLike;
    void f;
    const p = new OpenAIProvider(settings, fNative);
    const result = await p.completeNative!({
      system: "sys",
      tools: request.tools,
      messages: [{ role: "user", content: "read a file" }],
    });
    expect(result.toolCalls).toEqual([{ id: "call_9", name: "fs_read", args: { path: "a.md" } }]);
    expect(result.content).toBe("");
  });

  it("OpenAI maps native history to tool messages", async () => {
    const f = recordingFetch(200, null);
    let captured: Record<string, unknown> | undefined;
    const fNative = Object.assign(
      async (url: string, init?: { body?: string }) => {
        captured = { url, body: init?.body ? JSON.parse(init.body) : null };
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ choices: [{ message: { content: "done", tool_calls: [] } }] }),
        };
      },
      {}
    ) as unknown as FetchLike;
    void f;
    const p = new OpenAIProvider(settings, fNative);
    await p.completeNative!({
      system: "s",
      tools: [],
      messages: [
        { role: "user", content: "go" },
        { role: "assistant", content: "thinking", toolCalls: [{ id: "c1", name: "datetime", args: {} }] },
        { role: "tool", content: "2026", toolCallId: "c1" },
      ],
    });
    const body = captured!.body as { messages: { role: string; tool_call_id?: string; tool_calls?: unknown[] }[] };
    const roles = body.messages.map((m) => m.role);
    expect(roles).toEqual(["system", "user", "assistant", "tool"]);
    expect(body.messages[2].tool_calls).toHaveLength(1);
    expect(body.messages[3].tool_call_id).toBe("c1");
  });

  it("Anthropic parses tool_use blocks and merges tool results", async () => {
    let captured: Record<string, unknown> | undefined;
    const fNative = Object.assign(
      async (_url: string, init?: { body?: string }) => {
        captured = init?.body ? JSON.parse(init.body) : null;
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              content: [
                { type: "text", text: "Checking." },
                { type: "tool_use", id: "tu1", name: "fs_read", input: { path: "x.md" } },
              ],
            }),
        };
      },
      {}
    ) as unknown as FetchLike;
    const p = new AnthropicProvider(settings, fNative);
    const result = await p.completeNative!({
      system: "s",
      tools: request.tools,
      messages: [
        { role: "user", content: "go" },
        { role: "assistant", content: "checking", toolCalls: [{ id: "tu0", name: "datetime", args: {} }] },
        { role: "tool", content: "noon", toolCallId: "tu0" },
      ],
    });
    expect(result.content).toBe("Checking.");
    expect(result.toolCalls).toEqual([{ id: "tu1", name: "fs_read", args: { path: "x.md" } }]);
    const body = captured as unknown as { tools: { name: string; input_schema: unknown }[]; messages: { role: string; content: unknown[] }[] };
    expect(body.tools[0].name).toBe("t");
    expect(body.tools[0].input_schema).toBeDefined();
    expect(body.messages[0].role).toBe("user");
    expect(body.messages[1].role).toBe("assistant");
    expect(body.messages[2].role).toBe("user");
    expect(
      (body.messages[2].content as { type: string }[]).some((b) => b.type === "tool_result")
    ).toBe(true);
  });
});

describe("vision wire formats", () => {
  it("OpenAI serializes image messages as image_url blocks", async () => {
    let captured: Record<string, unknown> | undefined;
    const f = Object.assign(
      async (_url: string, init?: { body?: string }) => {
        captured = init?.body ? JSON.parse(init.body) : null;
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ choices: [{ message: { content: "seen", tool_calls: [] } }] }),
        };
      },
      {}
    ) as unknown as FetchLike;
    const p = new OpenAIProvider(settings, f);
    await p.completeNative!({
      system: "s",
      tools: [],
      messages: [
        { role: "user", content: "look", images: [{ base64: "QUJD", mediaType: "image/png" }] },
      ],
    });
    const msgs = (captured as { messages: { content: unknown }[] }).messages;
    const msg = msgs[1];
    const content = msg.content as { type: string; image_url?: { url: string } }[];
    expect(content[0]).toEqual({ type: "text", text: "look" });
    expect(content[1].type).toBe("image_url");
    expect(content[1].image_url?.url).toBe("data:image/png;base64,QUJD");
  });

  it("Anthropic serializes image messages as base64 source blocks", async () => {
    let captured: Record<string, unknown> | undefined;
    const f = Object.assign(
      async (_url: string, init?: { body?: string }) => {
        captured = init?.body ? JSON.parse(init.body) : null;
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ content: [{ type: "text", text: "seen" }] }),
        };
      },
      {}
    ) as unknown as FetchLike;
    const p = new AnthropicProvider(settings, f);
    await p.completeNative!({
      system: "s",
      tools: [],
      messages: [
        { role: "user", content: "look", images: [{ base64: "QUJD", mediaType: "image/png" }] },
      ],
    });
    const msg = (captured as { messages: { content: unknown[] }[] }).messages[0];
    const content = msg.content as { type: string; source?: { type: string; media_type: string; data: string } }[];
    expect(content[0].type).toBe("image");
    expect(content[0].source).toEqual({
      type: "base64",
      media_type: "image/png",
      data: "QUJD",
    });
  });
});

describe("withRetry", () => {
  it("retries 5xx once and succeeds", async () => {
    const { withRetry } = await import("../core/providers");
    let calls = 0;
    const f: FetchLike = async () => {
      calls++;
      if (calls === 1) return { ok: false, status: 503, text: async () => "" };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ choices: [{ message: { content: "back" } }] }),
      };
    };
    const p = new OpenAIProvider(settings, withRetry(f));
    const out = await p.complete(request);
    expect(out).toBe("back");
    expect(calls).toBe(2);
  });

  it("fails fast on deterministic 4xx", async () => {
    const { withRetry } = await import("../core/providers");
    let calls = 0;
    const f: FetchLike = async () => {
      calls++;
      return { ok: false, status: 401, text: async () => "unauthorized" };
    };
    const p = new OpenAIProvider(settings, withRetry(f));
    await expect(p.complete(request)).rejects.toThrow(/401/);
    expect(calls).toBe(1);
  });

  it("retries network errors then gives up with the last error", async () => {
    const { withRetry } = await import("../core/providers");
    let calls = 0;
    const f: FetchLike = async () => {
      calls++;
      throw new Error("connection reset");
    };
    const wrapped = withRetry(f);
    await expect(wrapped("https://x.test")).rejects.toThrow("connection reset");
    expect(calls).toBe(3);
  });
});
