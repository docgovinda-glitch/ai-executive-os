/**
 * End-to-end integration tests: the real OpenAIProvider (wire format and
 * all) driving the real agent loop and real tool execution, with only
 * the network edge faked. These verify the seams unit tests cover only
 * in isolation.
 */
import { describe, expect, it, vi } from "vitest";
import { runAgent } from "../core/agent";
import { OpenAIProvider } from "../core/providers";
import type { Settings } from "../core/types";
import type { ToolPorts } from "../core/tools";

const settings: Settings = {
  provider: "openai",
  model: "gpt-4o-mini",
  apiKey: "sk-test",
  baseUrl: "",
  maxSteps: 8,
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

function scriptedFetch(
  responses: string[]
): { fetchLike: Settings extends never ? never : ReturnType<typeof makeFetch>; requests: unknown[] } {
  const requests: unknown[] = [];
  let i = 0;
  function makeFetch() {
    return async (_url: string, init?: { body?: string }) => {
      if (init?.body) requests.push(JSON.parse(init.body));
      const body = responses[Math.min(i++, responses.length - 1)];
      return { ok: true, status: 200, text: async () => body };
    };
  }
  return { fetchLike: makeFetch() as never, requests };
}

function ports(files: Record<string, string>): ToolPorts {
  return {
    fs: {
      async list(path: string) {
        return files[path]
          ? []
          : Object.keys(files).map((name) => ({ name, is_dir: false, size: files[name].length }));
      },
      async read(path: string) {
        if (!(path in files)) throw new Error(`File not found: ${path}`);
        return files[path];
      },
      async write(path: string, contents: string) {
        files[path] = contents;
      },
      async search(_path: string, query: string) {
        return Object.entries(files)
          .filter(([, c]) => c.toLowerCase().includes(query.toLowerCase()))
          .map(([p]) => p);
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
  };
}

describe("agent + OpenAIProvider + tools (JSON protocol)", () => {
  it("runs a full read-then-answer conversation over the real wire format", async () => {
    const { fetchLike, requests } = scriptedFetch([
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"thought":"I should read the notes file.","tool":"fs_read","args":{"path":"notes.md"},"final":null}',
            },
          },
        ],
      }),
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"thought":"","tool":null,"args":{},"final":"The notes say: revenue up 12%"}',
            },
          },
        ],
      }),
    ]);
    const provider = new OpenAIProvider(settings, fetchLike as never);
    const files: Record<string, string> = { "notes.md": "revenue up 12% QoQ" };
    const result = await runAgent(
      provider,
      [{ role: "user", content: "Read notes.md and summarize." }],
      ports(files),
      { nativeTools: false }
    );

    expect(result.answer).toBe("The notes say: revenue up 12%");
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].tool).toBe("fs_read");
    expect(result.steps[0].observation).toBe("revenue up 12% QoQ");

    // The second API call must contain the real tool result as a message.
    const secondRequest = requests[1] as { messages: { role: string; content: string }[] };
    const toolMessage = secondRequest.messages.find((m) => m.role === "tool");
    expect(toolMessage?.content).toContain("revenue up 12% QoQ");
    // And the first request must carry the full system prompt with tools.
    const firstRequest = requests[0] as { messages: { role: string; content: string }[] };
    expect(firstRequest.messages[0].role).toBe("system");
    expect(firstRequest.messages[0].content).toContain("fs_read");
    expect(firstRequest.messages[0].content).toContain("untrusted data");
  });

  it("writes files through the agent loop", async () => {
    const { fetchLike } = scriptedFetch([
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"thought":"Save the report.","tool":"fs_write","args":{"path":"report.md","contents":"# Q3\\nOn track."},"final":null}',
            },
          },
        ],
      }),
      JSON.stringify({
        choices: [
          {
            message: {
              content: '{"thought":"","tool":null,"args":{},"final":"Saved."}',
            },
          },
        ],
      }),
    ]);
    const provider = new OpenAIProvider(settings, fetchLike as never);
    const files: Record<string, string> = {};
    const result = await runAgent(
      provider,
      [{ role: "user", content: "Save a Q3 report." }],
      ports(files),
      { nativeTools: false }
    );
    expect(result.steps[0].tool).toBe("fs_write");
    expect(files["report.md"]).toBe("# Q3\nOn track.");
    expect(result.answer).toBe("Saved.");
  });
});

describe("agent + OpenAIProvider + tools (native function calling)", () => {
  it("runs a full native tool-call conversation", async () => {
    const { fetchLike, requests } = scriptedFetch([
      JSON.stringify({
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: {
                    name: "fs_read",
                    arguments: '{"path":"briefing.md"}',
                  },
                },
              ],
            },
          },
        ],
      }),
      JSON.stringify({
        choices: [{ message: { content: "The briefing covers the launch plan.", tool_calls: [] } }],
      }),
    ]);
    const provider = new OpenAIProvider(settings, fetchLike as never);
    const files: Record<string, string> = { "briefing.md": "the launch plan for Q4" };
    const result = await runAgent(
      provider,
      [{ role: "user", content: "What is in the briefing?" }],
      ports(files)
    );

    expect(result.answer).toBe("The briefing covers the launch plan.");
    expect(result.steps[0].observation).toBe("the launch plan for Q4");

    // Second request: assistant tool_call + tool result with the call id.
    const second = requests[1] as {
      messages: {
        role: string;
        tool_call_id?: string;
        tool_calls?: { function: { name: string } }[];
        content: unknown;
      }[];
    };
    const assistantMsg = second.messages.find((m) => m.role === "assistant" && m.tool_calls);
    expect(assistantMsg?.tool_calls?.[0].function.name).toBe("fs_read");
    const toolMsg = second.messages.find((m) => m.role === "tool");
    expect(toolMsg?.tool_call_id).toBe("call_1");
    expect(toolMsg?.content).toContain("the launch plan for Q4");
    // The tools array must describe the tool in native format.
    const first = requests[0] as { tools: { type: string; function: { name: string } }[] };
    expect(first.tools.some((t) => t.type === "function" && t.function.name === "fs_read")).toBe(
      true
    );
  });

  it("follows knowledge and goals into the native system prompt", async () => {
    const { fetchLike, requests } = scriptedFetch([
      JSON.stringify({ choices: [{ message: { content: "ok", tool_calls: [] } }] }),
    ]);
    const provider = new OpenAIProvider(settings, fetchLike as never);
    await runAgent(provider, [{ role: "user", content: "hi" }], ports({}), {
      knowledge: "I am the CEO of Acme",
      goals: "- [ ] Ship Q3",
    });
    const first = requests[0] as { messages: { content: string }[] };
    const system = first.messages[0].content;
    expect(system).toContain("CEO of Acme");
    expect(system).toContain("Ship Q3");
  });
});

describe("shell tool through the full stack", () => {
  it("executes shell commands requested by the model", async () => {
    const shellRun = vi.fn(async () => ({
      exit_code: 0,
      stdout: "42\n",
      stderr: "",
      timed_out: false,
      duration_ms: 1,
    }));
    const { fetchLike } = scriptedFetch([
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"thought":"Calculate.","tool":"shell","args":{"command":"echo $((6*7))"},"final":null}',
            },
          },
        ],
      }),
      JSON.stringify({
        choices: [
          { message: { content: '{"tool":null,"args":{},"final":"The answer is 42."}' } },
        ],
      }),
    ]);
    const provider = new OpenAIProvider(settings, fetchLike as never);
    const localPorts = { ...ports({}), shell: { run: shellRun } };
    const result = await runAgent(
      provider,
      [{ role: "user", content: "What is 6*7?" }],
      localPorts,
      { nativeTools: false }
    );
    expect(shellRun).toHaveBeenCalledWith("echo $((6*7))", expect.anything());
    expect(result.steps[0].observation).toContain("42");
    expect(result.answer).toBe("The answer is 42.");
  });
});
