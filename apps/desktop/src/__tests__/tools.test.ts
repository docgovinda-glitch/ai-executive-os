import { describe, expect, it } from "vitest";
import { executeTool } from "../core/tools";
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
  },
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
      http: { fetch: async () => "x".repeat(50000) },
    };
    const r = await executeTool("http_fetch", { url: "https://ok.test" }, long);
    expect(r.output.length).toBeLessThanOrEqual(20000);
  });
});
