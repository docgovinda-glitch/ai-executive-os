import { describe, expect, it } from "vitest";
import { executeTool, parseDuckDuckGoResults, substituteTemplate } from "../core/tools";
import type { ToolPorts } from "../core/tools";

const ports: ToolPorts = {
  fs: {
    list: async () => [{ name: "a.txt", is_dir: false, size: 5 }],
    read: async () => "contents",
    write: async () => {},
    search: async () => ["a.txt"],
  },
  http: {
    fetch: async (url: string) => {
      if (url === "https://ok.test") return "page body";
      throw new Error("boom");
    },
    request: async (url: string) => {
      if (url.startsWith("https://lite.duckduckgo.com")) return "<html>search</html>";
      if (url.startsWith("https://api.test/")) return "custom response";
      throw new Error("boom");
    },
  },
  shell: {
    run: async () => ({ exit_code: 0, stdout: "hi", stderr: "", timed_out: false, duration_ms: 1 }),
  },
  clock: () => "2026-01-01T00:00:00.000Z",
};

describe("executeTool", () => {
  it("lists files", async () => {
    const r = await executeTool("fs_list", { path: "." }, ports);
    expect(r.ok).toBe(true);
    expect(r.output).toContain("a.txt");
  });

  it("writes and reports", async () => {
    const r = await executeTool("fs_write", { path: "x.txt", contents: "hi" }, ports);
    expect(r.ok).toBe(true);
    expect(r.output).toBe("Wrote x.txt");
  });

  it("returns ok=false on tool exceptions", async () => {
    const r = await executeTool("fs_read", { path: "nope" }, {
      ...ports,
      fs: {
        ...ports.fs,
        read: async () => {
          throw new Error("File not found");
        },
      },
    });
    expect(r.ok).toBe(false);
    expect(r.output).toContain("File not found");
  });

  it("rejects non-http urls", async () => {
    const r = await executeTool("http_fetch", { url: "file:///etc/passwd" }, ports);
    expect(r.ok).toBe(false);
  });

  it("rejects unknown tools", async () => {
    const r = await executeTool("rm_rf", {}, ports);
    expect(r.ok).toBe(false);
    expect(r.output).toContain("Unknown tool");
  });

  it("truncates long http bodies", async () => {
    const long: ToolPorts = {
      ...ports,
      http: {
        fetch: async () => "x".repeat(50000),
        request: async () => "x".repeat(50000),
      },
    };
    const r = await executeTool("http_fetch", { url: "https://ok.test" }, long);
    expect(r.output.length).toBeLessThanOrEqual(20000);
  });
});

describe("new tools", () => {
  it("datetime returns the clock value", async () => {
    const r = await executeTool("datetime", {}, ports);
    expect(r.ok).toBe(true);
    expect(r.output).toBe("2026-01-01T00:00:00.000Z");
  });

  it("shell reports exit code and output", async () => {
    const r = await executeTool("shell", { command: "echo hi" }, ports);
    expect(r.ok).toBe(true);
    expect(r.output).toContain("exit_code: 0");
    expect(r.output).toContain("hi");
  });

  it("shell marks non-zero exits as failed", async () => {
    const failing: ToolPorts = {
      ...ports,
      shell: {
        run: async () => ({ exit_code: 1, stdout: "", stderr: "boom", timed_out: false, duration_ms: 1 }),
      },
    };
    const r = await executeTool("shell", { command: "bad" }, failing);
    expect(r.ok).toBe(false);
    expect(r.output).toContain("boom");
  });

  it("web_search formats results", async () => {
    const html = `
      <a rel="nofollow" class="result-link" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Faxample.com%2Fa&amp;rut=1">Example <b>Page</b></a>
      <td class="result-snippet">The &amp;best snippet</td>`;
    const searchPorts: ToolPorts = {
      ...ports,
      http: { ...ports.http, request: async () => html },
    };
    const r = await executeTool("web_search", { query: "example" }, searchPorts);
    expect(r.ok).toBe(true);
    expect(r.output).toContain("1. Example Page");
    expect(r.output).toContain("https://axample.com/a");
    expect(r.output).toContain("The &best snippet");
  });

  it("executes custom HTTP tools with template substitution", async () => {
    const custom = [
      {
        name: "stock_price",
        description: "Get a stock price",
        method: "GET" as const,
        urlTemplate: "https://api.test/quote?symbol={{symbol}}",
        headers: {},
        bodyTemplate: "",
      },
    ];
    const seen: string[] = [];
    const customPorts: ToolPorts = {
      ...ports,
      http: {
        ...ports.http,
        request: async (url: string) => {
          seen.push(url);
          return '{"price": 123}';
        },
      },
    };
    const r = await executeTool("custom:stock_price", { symbol: "ACME" }, customPorts, custom);
    expect(r.ok).toBe(true);
    expect(seen[0]).toBe("https://api.test/quote?symbol=ACME");
    expect(r.output).toContain("123");
  });

  it("rejects custom tools with non-http URLs and unknown names", async () => {
    const custom = [
      {
        name: "bad",
        description: "d",
        method: "GET" as const,
        urlTemplate: "file:///etc/passwd",
        headers: {},
        bodyTemplate: "",
      },
    ];
    const r1 = await executeTool("custom:bad", {}, ports, custom);
    expect(r1.ok).toBe(false);
    const r2 = await executeTool("custom:missing", {}, ports, custom);
    expect(r2.ok).toBe(false);
  });
});

describe("substituteTemplate", () => {
  it("replaces placeholders with arg values", () => {
    expect(substituteTemplate("https://x.test/{{a}}/{{b}}", { a: "1", b: "2" })).toBe(
      "https://x.test/1/2"
    );
  });
  it("leaves unknown placeholders untouched", () => {
    expect(substituteTemplate("{{a}} {{missing}}", { a: "1" })).toBe("1 {{missing}}");
  });
});

describe("parseDuckDuckGoResults", () => {
  it("parses and cleans html", () => {
    const html = `
      <a class="result-link" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Freal.test%2Fdoc">Real &#x27;Doc&#x27;</a>
      <td class="result-snippet">A&nbsp;snippet here</td>
      <a class="result-link" href="https://plain.test/x">Plain</a>`;
    const results = parseDuckDuckGoResults(html);
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({
      title: "Real 'Doc'",
      url: "https://real.test/doc",
      snippet: "A snippet here",
    });
    expect(results[1].title).toBe("Plain");
  });
});

describe("custom_tool_create", () => {
  it("creates a validated tool after approval", async () => {
    const created: unknown[] = [];
    const okPorts: ToolPorts = {
      ...ports,
      confirm: async () => true,
      createCustomTool: async (tool) => {
        created.push(tool);
      },
    };
    const r = await executeTool(
      "custom_tool_create",
      {
        name: "weather_lookup",
        description: "Get weather for a city",
        method: "GET",
        urlTemplate: "https://api.test/weather?city={{city}}",
      },
      okPorts
    );
    expect(r.ok).toBe(true);
    expect(r.output).toContain("custom:weather_lookup");
    expect(created).toEqual([
      {
        name: "weather_lookup",
        description: "Get weather for a city",
        method: "GET",
        urlTemplate: "https://api.test/weather?city={{city}}",
        headers: {},
        bodyTemplate: "",
      },
    ]);
  });

  it("declines creation without user approval", async () => {
    const created: unknown[] = [];
    const noPorts: ToolPorts = {
      ...ports,
      confirm: async () => false,
      createCustomTool: async (tool) => {
        created.push(tool);
      },
    };
    const r = await executeTool(
      "custom_tool_create",
      { name: "x_tool", description: "d", urlTemplate: "https://x.test/api" },
      noPorts
    );
    expect(r.ok).toBe(false);
    expect(created).toHaveLength(0);
  });

  it("rejects invalid names and URLs", async () => {
    const okPorts: ToolPorts = { ...ports, confirm: async () => true, createCustomTool: async () => {} };
    const badName = await executeTool(
      "custom_tool_create",
      { name: "Bad Name!", description: "d", urlTemplate: "https://x.test" },
      okPorts
    );
    expect(badName.ok).toBe(false);
    expect(badName.output).toContain("snake_case");
    const badUrl = await executeTool(
      "custom_tool_create",
      { name: "fine_name", description: "d", urlTemplate: "ftp://x.test" },
      okPorts
    );
    expect(badUrl.ok).toBe(false);
    expect(badUrl.output).toContain("http(s)");
  });
});
