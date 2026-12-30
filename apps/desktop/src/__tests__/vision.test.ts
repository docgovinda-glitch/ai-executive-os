import { describe, expect, it, vi } from "vitest";
import { runAgent } from "../core/agent";
import type { LLMProvider, NativeResult } from "../core/types";
import type { ToolPorts } from "../core/tools";

const calls: { messages: { role: string; images?: { base64: string }[] }[] }[] = [];

function provider(responses: NativeResult[]): LLMProvider {
  let i = 0;
  return {
    name: "fake-native",
    async complete() {
      return "unused";
    },
    async completeNative(req) {
      calls.push(req as never);
      return responses[Math.min(i++, responses.length - 1)];
    },
  };
}

function ports(): ToolPorts {
  return {
    fs: {
      async list() {
        return [];
      },
      async read() {
        return "";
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
        return { exit_code: 0, stdout: "", stderr: "", timed_out: false, duration_ms: 0 };
      },
    },
    clock: () => "2026-01-01T00:00:00.000Z",
    computer: {
      captureScreen: vi.fn(async () => ({
        path: "/shots/x.png",
        width: 800,
        height: 600,
        base64: "cGl4ZWxz",
      })),
      mouseClick: vi.fn(async () => {}),
      mouseMove: vi.fn(async () => {}),
      scroll: vi.fn(async () => {}),
      typeText: vi.fn(async () => {}),
      pressKey: vi.fn(async () => {}),
    },
    confirm: async () => true,
  };
}

describe("agent vision", () => {
  it("attaches screenshots as vision messages after capture", async () => {
    const p = provider([
      { content: "looking", toolCalls: [{ id: "c1", name: "screen_capture", args: {} }] },
      { content: "I can see the screen now.", toolCalls: [] },
    ]);
    const result = await runAgent(p, [{ role: "user", content: "look at my screen" }], ports());
    expect(result.answer).toBe("I can see the screen now.");
    const secondCallMessages = calls[1].messages;
    const visionMsg = secondCallMessages.find((m) => m.images?.length);
    expect(visionMsg).toBeTruthy();
    expect(visionMsg!.images![0].base64).toBe("cGl4ZWxz");
  });
});
