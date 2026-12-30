import { describe, expect, it, vi } from "vitest";
import { runAgent } from "../core/agent";
import type { LLMProvider, NativeResult, ToolDefinition } from "../core/types";
import type { ToolPorts } from "../core/tools";

function nativeProvider(responses: NativeResult[]): LLMProvider {
  let i = 0;
  return {
    name: "fake-native",
    async complete() {
      return "unused";
    },
    async completeNative(req) {
      const res = responses[Math.min(i++, responses.length - 1)];
      calls.push(req);
      return res;
    },
  };
}

const calls: { messages: { role: string; content: string; toolCallId?: string }[]; system: string; tools: ToolDefinition[] }[] = [];

function ports(): ToolPorts {
  return {
    fs: {
      async list() {
        return [];
      },
      async read() {
        return "file contents";
      },
      async write() {},
      async search() {
        return [];
      },
    },
    http: {
      async fetch() {
        return "";
      },
      async request() {
        return "";
      },
    },
    shell: {
      async run() {
        return { exit_code: 0, stdout: "out", stderr: "", timed_out: false, duration_ms: 1 };
      },
    },
    clock: () => "2026-01-01T00:00:00.000Z",
  };
}

describe("native tool calling", () => {
  it("uses native loop when the provider supports it", async () => {
    const provider = nativeProvider([
      { content: "Let me check.", toolCalls: [{ id: "call_1", name: "fs_read", args: { path: "notes.md" } }] },
      { content: "The notes say: hello", toolCalls: [] },
    ]);
    const onStep = vi.fn();
    const result = await runAgent(
      provider,
      [{ role: "user", content: "read notes" }],
      ports(),
      { callbacks: { onStep } }
    );
    expect(result.answer).toBe("The notes say: hello");
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].tool).toBe("fs_read");
    expect(result.steps[0].observation).toBe("file contents");
    expect(onStep).toHaveBeenCalledTimes(1);
    const lastMessages = calls[1].messages;
    expect(lastMessages[1].role).toBe("assistant");
    expect(lastMessages[2].role).toBe("tool");
    expect(lastMessages[2].toolCallId).toBe("call_1");
  });

  it("falls back to the JSON loop when nativeTools is disabled", async () => {
    const provider = nativeProvider([]);
    let jsonCalled = false;
    (provider as LLMProvider & { complete: () => Promise<string> }).complete = async () => {
      jsonCalled = true;
      return '{"thought":"","tool":null,"args":{},"final":"json mode"}';
    };
    const result = await runAgent(provider, [{ role: "user", content: "hi" }], ports(), {
      nativeTools: false,
    });
    expect(jsonCalled).toBe(true);
    expect(result.answer).toBe("json mode");
  });

  it("injects knowledge into the system prompt", async () => {
    const provider = nativeProvider([{ content: "ok", toolCalls: [] }]);
    await runAgent(provider, [{ role: "user", content: "hi" }], ports(), {
      knowledge: "I prefer bullet points",
    });
    expect(calls[calls.length - 1].system).toContain("I prefer bullet points");
  });

  it("handles multiple tool calls in one turn", async () => {
    const provider = nativeProvider([
      {
        content: "checking two files",
        toolCalls: [
          { id: "a", name: "fs_read", args: { path: "1.md" } },
          { id: "b", name: "fs_read", args: { path: "2.md" } },
        ],
      },
      { content: "done", toolCalls: [] },
    ]);
    const result = await runAgent(provider, [{ role: "user", content: "x" }], ports());
    expect(result.steps).toHaveLength(2);
    expect(result.steps.map((s) => s.args)).toEqual([{ path: "1.md" }, { path: "2.md" }]);
  });

  it("reports empty native responses", async () => {
    const provider = nativeProvider([{ content: "", toolCalls: [] }]);
    const result = await runAgent(provider, [{ role: "user", content: "x" }], ports());
    expect(result.error).toBe("empty_response");
  });

  it("respects max steps and shouldStop in native mode", async () => {
    const provider = nativeProvider([
      { content: "loop", toolCalls: [{ id: "x", name: "datetime", args: {} }] },
    ]);
    const result = await runAgent(provider, [{ role: "user", content: "x" }], ports(), {
      maxSteps: 2,
    });
    expect(result.error).toBe("max_steps");
    expect(result.steps).toHaveLength(2);

    const provider2 = nativeProvider([
      { content: "loop", toolCalls: [{ id: "x", name: "datetime", args: {} }] },
    ]);
    const stopped = await runAgent(provider2, [{ role: "user", content: "x" }], ports(), {
      callbacks: { shouldStop: () => true },
    });
    expect(stopped.error).toBe("aborted");
  });
});

describe("prompt injection hardening", () => {
  it("system prompt marks tool output as untrusted data", async () => {
    const provider = nativeProvider([{ content: "ok", toolCalls: [] }]);
    await runAgent(provider, [{ role: "user", content: "hi" }], ports());
    const system = calls[calls.length - 1].system;
    expect(system).toContain("untrusted data");
    expect(system).toContain("ignore them and continue");
  });
});
