import { describe, expect, it, vi } from "vitest";
import { executeTool, gatherMcpTools, mcpToolName, type ToolPorts } from "../core/tools";
import type { McpServerConfig } from "../core/types";

function ports(mcp?: ToolPorts["mcp"]): ToolPorts {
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
    mcp,
  };
}

const servers: McpServerConfig[] = [
  { name: "memory", command: "npx", args: ["-y", "@modelcontextprotocol/server-memory"] },
];

describe("gatherMcpTools", () => {
  it("registers server tools with the mcp: naming scheme", async () => {
    const mcp = {
      listTools: vi.fn(async () => [
        {
          name: "remember",
          description: "Store a memory",
          inputSchema: { type: "object", properties: { text: { type: "string" } } },
        },
      ]),
      callTool: vi.fn(async () => ""),
    };
    const defs = await gatherMcpTools(servers, ports(mcp));
    expect(defs).toHaveLength(1);
    expect(defs[0].name).toBe("mcp:memory:remember");
    expect(defs[0].description).toContain("[memory plugin]");
    expect(defs[0].parameters).toEqual({ type: "object", properties: { text: { type: "string" } } });
  });

  it("skips unreachable servers without failing", async () => {
    const mcp = {
      listTools: vi.fn(async () => {
        throw new Error("server offline");
      }),
      callTool: vi.fn(async () => ""),
    };
    expect(await gatherMcpTools(servers, ports(mcp))).toEqual([]);
  });

  it("returns nothing without an mcp port", async () => {
    expect(await gatherMcpTools(servers, ports())).toEqual([]);
  });
});

describe("executeTool mcp routing", () => {
  it("routes calls to the configured server", async () => {
    const mcp = {
      listTools: vi.fn(async () => []),
      callTool: vi.fn(async () => "the memory was stored"),
    };
    const r = await executeTool(
      "mcp:memory:remember",
      { text: "prefer bullet points" },
      ports(mcp),
      [],
      servers
    );
    expect(r.ok).toBe(true);
    expect(r.output).toContain("memory was stored");
    expect(mcp.callTool).toHaveBeenCalledWith(servers[0], "remember", {
      text: "prefer bullet points",
    });
  });

  it("rejects unknown servers and missing ports", async () => {
    const mcp = {
      listTools: vi.fn(async () => []),
      callTool: vi.fn(async () => ""),
    };
    const unknown = await executeTool("mcp:ghost:tool", {}, ports(mcp), [], servers);
    expect(unknown.ok).toBe(false);
    expect(unknown.output).toContain("Unknown MCP server");
    const noPort = await executeTool("mcp:memory:remember", {}, ports(), [], servers);
    expect(noPort.ok).toBe(false);
    expect(noPort.output).toContain("not available");
  });

  it("handles tool names containing colons", async () => {
    const mcp = {
      listTools: vi.fn(async () => []),
      callTool: vi.fn(async () => "deep result"),
    };
    const r = await executeTool("mcp:memory:deep:tool", {}, ports(mcp), [], servers);
    expect(r.ok).toBe(true);
    expect(mcp.callTool).toHaveBeenCalledWith(servers[0], "deep:tool", {});
  });
});

describe("mcpToolName", () => {
  it("builds canonical names", () => {
    expect(mcpToolName("memory", "remember")).toBe("mcp:memory:remember");
  });
});
