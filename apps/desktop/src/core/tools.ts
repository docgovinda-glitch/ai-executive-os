import type { FsPort, HttpPort, ToolDefinition, ToolResult } from "./types";

export interface ToolPorts {
  fs: FsPort;
  http: HttpPort;
}

export function builtinToolDefinitions(): ToolDefinition[] {
  return [
    {
      name: "fs_list",
      description: "List files in the user's AI Executive OS workspace directory.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "relative path, '.' for root" } },
        required: ["path"],
      },
    },
    {
      name: "fs_read",
      description: "Read a UTF-8 text file from the workspace.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "relative file path" } },
        required: ["path"],
      },
    },
    {
      name: "fs_write",
      description: "Create or overwrite a text file in the workspace. Parent folders are created automatically.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "relative file path" },
          contents: { type: "string", description: "full file contents" },
        },
        required: ["path", "contents"],
      },
    },
    {
      name: "fs_search",
      description: "Search all text files under a workspace folder for a case-insensitive substring. Returns matching file paths.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "relative folder to search, '.' for whole workspace" },
          query: { type: "string", description: "text to find" },
        },
        required: ["path", "query"],
      },
    },
    {
      name: "http_fetch",
      description: "Fetch a web page or API by URL and return the raw response body as text.",
      parameters: {
        type: "object",
        properties: { url: { type: "string", description: "absolute http(s) URL" } },
        required: ["url"],
      },
    },
  ];
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ports: ToolPorts
): Promise<ToolResult> {
  try {
    switch (name) {
      case "fs_list": {
        const entries = await ports.fs.list(str(args.path, "."));
        return { ok: true, output: JSON.stringify(entries) };
      }
      case "fs_read":
        return { ok: true, output: await ports.fs.read(str(args.path)) };
      case "fs_write":
        await ports.fs.write(str(args.path), str(args.contents));
        return { ok: true, output: `Wrote ${str(args.path)}` };
      case "fs_search": {
        const hits = await ports.fs.search(str(args.path, "."), str(args.query));
        return { ok: true, output: hits.length ? hits.join("\n") : "No matches." };
      }
      case "http_fetch": {
        const url = str(args.url);
        if (!/^https?:\/\//.test(url)) {
          return { ok: false, output: "Only http(s) URLs are allowed." };
        }
        const body = await ports.http.fetch(url);
        return { ok: true, output: body.slice(0, 20000) };
      }
      default:
        return { ok: false, output: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : String(err) };
  }
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
