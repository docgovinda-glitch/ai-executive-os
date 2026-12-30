import { describe, expect, it, vi } from "vitest";
import { runAgent } from "../core/agent";
import type { ChatMessage, LLMProvider } from "../core/types";
import type { ToolPorts } from "../core/tools";

function fakeProvider(responses: string[]): LLMProvider & { calls: ChatMessage[][] } {
  const calls: ChatMessage[][] = [];
  let i = 0;
  return {
    name: "fake",
    calls,
    async complete(req) {
      calls.push(req.messages.map((m) => ({ ...m })));
      return responses[Math.min(i++, responses.length - 1)];
    },
  };
}

function fakePorts(): ToolPorts & { written: Record<string, string>; http: { fetch(url: string): Promise<string>; request(url: string): Promise<string> } } {
  const files: Record<string, string> = { "notes.md": "quarterly numbers inside" };
  const written: Record<string, string> = {};
  return {
    written,
    fs: {
      async list() {
        return [{ name: "notes.md", is_dir: false, size: 22 }];
      },
      async read(p) {
        if (!(p in files)) throw new Error(`File not found: ${p}`);
        return files[p];
      },
      async write(p, contents) {
        files[p] = contents;
        written[p] = contents;
      },
      async search(_path, query) {
        return Object.entries(files)
          .filter(([, c]) => c.toLowerCase().includes(query.toLowerCase()))
          .map(([p]) => p);
      },
    },
    http: {
      async fetch(url) {
        if (url === "https://example.com") return "<html>hello</html>";
        throw new Error("network error");
      },
      async request(url: string) {
        if (url === "https://example.com") return "<html>hello</html>";
        throw new Error("network error");
      },
    },
    shell: {
      async run(command: string) {
        if (command === "echo hi") {
          return { exit_code: 0, stdout: "hi\n", stderr: "", timed_out: false, duration_ms: 1 };
        }
        return { exit_code: 1, stdout: "", stderr: "boom", timed_out: false, duration_ms: 1 };
      },
    },
    clock: () => "2026-01-01T00:00:00.000Z",
  };
}

describe("runAgent", () => {
  it("returns the final answer directly without tools", async () => {
    const provider = fakeProvider(['{"thought":"direct","tool":null,"args":{},"final":"All set."}']);
    const result = await runAgent(provider, [{ role: "user", content: "hi" }], fakePorts());
    expect(result.answer).toBe("All set.");
    expect(result.steps).toHaveLength(0);
    expect(result.error).toBeUndefined();
  });

  it("executes a tool then answers", async () => {
    const provider = fakeProvider([
      '{"thought":"need to read","tool":"fs_read","args":{"path":"notes.md"},"final":null}',
      '{"thought":"done","tool":null,"args":{},"final":"The notes say: quarterly numbers inside"}',
    ]);
    const ports = fakePorts();
    const onStep = vi.fn();
    const result = await runAgent(
      provider,
      [{ role: "user", content: "read notes.md" }],
      ports,
      { callbacks: { onStep } }
    );
    expect(result.answer).toContain("quarterly numbers");
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].tool).toBe("fs_read");
    expect(result.steps[0].observation).toBe("quarterly numbers inside");
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(provider.calls[1].some((m) => m.role === "tool")).toBe(true);
  });

  it("recovers when the tool errors and still answers", async () => {
    const provider = fakeProvider([
      '{"thought":"try","tool":"fs_read","args":{"path":"missing.txt"},"final":null}',
      '{"thought":"missing","tool":null,"args":{},"final":"File not found"}',
    ]);
    const result = await runAgent(provider, [{ role: "user", content: "read missing" }], fakePorts());
    expect(result.steps[0].observation).toContain("Tool error");
    expect(result.answer).toBe("File not found");
  });

  it("stops at max steps", async () => {
    const loop = '{"thought":"again","tool":"fs_list","args":{"path":"."},"final":null}';
    const provider = fakeProvider([loop]);
    const result = await runAgent(provider, [{ role: "user", content: "go" }], fakePorts(), {
      maxSteps: 3,
    });
    expect(result.error).toBe("max_steps");
    expect(result.steps).toHaveLength(3);
  });

  it("respects shouldStop", async () => {
    const loop = '{"thought":"again","tool":"fs_list","args":{"path":"."},"final":null}';
    const provider = fakeProvider([loop]);
    const result = await runAgent(provider, [{ role: "user", content: "go" }], fakePorts(), {
      maxSteps: 10,
      callbacks: { shouldStop: () => true },
    });
    expect(result.error).toBe("aborted");
  });

  it("writes files through the fs_write tool", async () => {
    const provider = fakeProvider([
      '{"thought":"write","tool":"fs_write","args":{"path":"out/report.md","contents":"# Q1"},"final":null}',
      '{"thought":"done","tool":null,"args":{},"final":"Report written"}',
    ]);
    const ports = fakePorts();
    const result = await runAgent(provider, [{ role: "user", content: "write report" }], ports);
    expect(ports.written["out/report.md"]).toBe("# Q1");
    expect(result.answer).toBe("Report written");
  });
});

describe("runAgent streaming", () => {
  it("forwards onDelta from the provider to callbacks", async () => {
    const provider: LLMProvider = {
      name: "fake",
      async complete(req) {
        req.onDelta?.("He");
        req.onDelta?.("llo");
        return '{"thought":"","tool":null,"args":{},"final":"Hello"}';
      },
    };
    const seen: string[] = [];
    const result = await runAgent(provider, [{ role: "user", content: "hi" }], fakePorts(), {
      callbacks: { onDelta: (t) => seen.push(t) },
    });
    expect(result.answer).toBe("Hello");
    expect(seen).toEqual(["He", "llo"]);
  });
});
