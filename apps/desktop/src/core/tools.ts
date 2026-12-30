import { htmlToText, looksLikeHtml } from "./html";
import type { McpPort, McpServerConfig, McpTool } from "./types";
import type {
  Clock,
  ComputerPort,
  Confirm,
  CustomTool,
  FsPort,
  HttpPort,
  ShellPort,
  ToolDefinition,
  ToolResult,
  WebSearchResult,
} from "./types";

export interface ToolPorts {
  fs: FsPort;
  http: HttpPort;
  shell: ShellPort;
  clock: Clock;
  computer?: ComputerPort;
  confirm?: Confirm;
  createCustomTool?: (tool: CustomTool) => Promise<void>;
  mcp?: McpPort;
}

export function mcpToolName(server: string, tool: string): string {
  return `mcp:${server}:${tool}`;
}

/** Queries MCP servers for their tools; failures are skipped, never fatal. */
export async function gatherMcpTools(
  servers: McpServerConfig[],
  ports: ToolPorts
): Promise<ToolDefinition[]> {
  const defs: ToolDefinition[] = [];
  if (!ports.mcp) return defs;
  for (const server of servers) {
    try {
      const tools: McpTool[] = await ports.mcp.listTools(server);
      for (const tool of tools) {
        defs.push({
          name: mcpToolName(server.name, tool.name),
          description: `[${server.name} plugin] ${tool.description}`,
          parameters:
            tool.inputSchema && typeof tool.inputSchema === "object"
              ? tool.inputSchema
              : { type: "object", properties: {} },
        });
      }
    } catch {
      /* server offline or incompatible — skip it */
    }
  }
  return defs;
}

export const COMPUTER_TOOLS: ToolDefinition[] = [
  {
    name: "screen_capture",
    description:
      "Capture a screenshot of the primary monitor. The PNG is saved under the workspace screenshots folder; returns the file path and dimensions.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "short file name for the screenshot" },
      },
      required: [],
    },
  },
  {
    name: "mouse_click",
    description:
      "Move the mouse to (x, y) and click. Coordinates are pixels on the primary monitor; use screen_capture first to see the screen.",
    parameters: {
      type: "object",
      properties: {
        x: { type: "number", description: "x pixel coordinate" },
        y: { type: "number", description: "y pixel coordinate" },
        button: { type: "string", description: "left (default), right, or middle" },
        double: { type: "boolean", description: "true for a double click" },
      },
      required: ["x", "y"],
    },
  },
  {
    name: "mouse_move",
    description: "Move the mouse pointer to (x, y) without clicking.",
    parameters: {
      type: "object",
      properties: {
        x: { type: "number", description: "x pixel coordinate" },
        y: { type: "number", description: "y pixel coordinate" },
      },
      required: ["x", "y"],
    },
  },
  {
    name: "type_text",
    description: "Type a string of text into the currently focused window.",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string", description: "the text to type" },
      },
      required: ["text"],
    },
  },
  {
    name: "press_key",
    description:
      "Press a single key: enter, tab, esc, backspace, delete, space, up, down, left, right, home, end, pageup, pagedown, f1-f12, or a single character.",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string", description: "key name, e.g. enter" },
      },
      required: ["key"],
    },
  },
  {
    name: "scroll",
    description: "Scroll vertically. Positive scrolls down, negative scrolls up.",
    parameters: {
      type: "object",
      properties: {
        amount_y: { type: "number", description: "scroll amount; positive = down" },
      },
      required: ["amount_y"],
    },
  },
];

const COMPUTER_TOOL_NAMES = new Set(COMPUTER_TOOLS.map((t) => t.name));

const createToolDef: ToolDefinition = {
  name: "custom_tool_create",
  description:
    "Create a new HTTP tool for yourself when no existing tool fits the task. Define a name, a description, and a URL template with {{param}} placeholders. Requires user approval. After creation you can call it as custom:<name>.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "short snake_case name" },
      description: { type: "string", description: "what the tool does (for your own use)" },
      method: { type: "string", description: "GET or POST" },
      urlTemplate: { type: "string", description: "URL with {{param}} placeholders" },
      bodyTemplate: { type: "string", description: "POST body template (optional)" },
    },
    required: ["name", "description", "urlTemplate"],
  },
};

const shellTool: ToolDefinition = {
  name: "shell",
  description:
    "Run a shell command inside the workspace directory and return stdout, stderr, and the exit code. Use for calculations, data processing, git, or anything the file tools cannot do. Commands have a 30s timeout.",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "the shell command to run" },
    },
    required: ["command"],
  },
};

const datetimeTool: ToolDefinition = {
  name: "datetime",
  description:
    "Get the current local date and time (ISO-8601). Use before any date-dependent reasoning.",
  parameters: { type: "object", properties: {} },
};

const webSearchTool: ToolDefinition = {
  name: "web_search",
  description:
    "Search the web and return the top results (title, URL, snippet). Use for research, facts, news, and competitive analysis. Follow up with http_fetch to read a promising result in full.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "the search query" },
    },
    required: ["query"],
  },
};

function customToolDefinition(tool: CustomTool): ToolDefinition {
  return {
    name: `custom:${tool.name}`,
    description: `${tool.description} (custom tool)`,
    parameters: {
      type: "object",
      properties: Object.fromEntries(
        [...tool.urlTemplate.matchAll(/\{\{(\w+)\}\}/g), ...tool.bodyTemplate.matchAll(/\{\{(\w+)\}\}/g)].map(
          (m) => [m[1], { type: "string", description: `value for ${m[1]}` }]
        )
      ),
      required: [],
    },
  };
}

export function allToolDefinitions(
  customTools: CustomTool[],
  shellEnabled: boolean,
  computerControlEnabled = false
): ToolDefinition[] {
  const defs: ToolDefinition[] = [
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
      description:
        "Create or overwrite a text file in the workspace. Parent folders are created automatically.",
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
      description:
        "Search all text files under a workspace folder for a case-insensitive substring. Returns matching file paths.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "relative folder, '.' for whole workspace" },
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
    webSearchTool,
    datetimeTool,
    createToolDef,
  ];
  if (shellEnabled) defs.push(shellTool);
  if (computerControlEnabled) defs.push(...COMPUTER_TOOLS);
  for (const t of customTools) defs.push(customToolDefinition(t));
  return defs;
}

export function builtinToolDefinitions(): ToolDefinition[] {
  return allToolDefinitions([], true);
}

export function substituteTemplate(
  template: string,
  args: Record<string, unknown>
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key) =>
    key in args ? String(args[key]) : whole
  );
}

export function parseDuckDuckGoResults(html: string, maxResults = 6): WebSearchResult[] {
  const results: WebSearchResult[] = [];
  const linkRe = /<a[^>]+class="result-link"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<td[^>]*class="result-snippet"[^>]*>([\s\S]*?)<\/td>/g;
  const links: { url: string; title: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    links.push({ url: decodeDdgUrl(m[1]), title: stripTags(m[2]) });
  }
  const snippets: string[] = [];
  while ((m = snippetRe.exec(html)) !== null) {
    snippets.push(stripTags(m[1]));
  }
  for (let i = 0; i < Math.min(links.length, maxResults); i++) {
    results.push({
      title: links[i].title,
      url: links[i].url,
      snippet: snippets[i] ?? "",
    });
  }
  return results.filter((r) => r.title || r.url);
}

function decodeDdgUrl(url: string): string {
  const match = url.match(/uddg=([^&]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return url;
    }
  }
  return url;
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ports: ToolPorts,
  customTools: CustomTool[] = [],
  mcpServers: McpServerConfig[] = []
): Promise<ToolResult> {
  try {
    if (COMPUTER_TOOL_NAMES.has(name)) {
      if (!ports.computer) {
        return { ok: false, output: "Computer control is not available." };
      }
      const approved = (await ports.confirm?.(name, args)) ?? false;
      if (!approved) {
        return { ok: false, output: "User declined this action. Do not retry without asking." };
      }
      switch (name) {
        case "screen_capture": {
          const shot = await ports.computer.captureScreen(str(args.name, "shot"));
          return {
            ok: true,
            output: `Screenshot captured (${shot.width}x${shot.height}), saved to ${shot.path}. The image is attached to this message; analyze it to decide your next action.`,
            image: { base64: shot.base64, mediaType: "image/png" },
          };
        }
        case "mouse_click":
          await ports.computer.mouseClick(
            num(args.x),
            num(args.y),
            str(args.button, "left"),
            args.double === true
          );
          return { ok: true, output: `Clicked ${str(args.button, "left")} at (${num(args.x)}, ${num(args.y)}).` };
        case "mouse_move":
          await ports.computer.mouseMove(num(args.x), num(args.y));
          return { ok: true, output: `Moved mouse to (${num(args.x)}, ${num(args.y)}).` };
        case "type_text":
          await ports.computer.typeText(str(args.text));
          return { ok: true, output: "Typed text." };
        case "press_key":
          await ports.computer.pressKey(str(args.key));
          return { ok: true, output: `Pressed ${str(args.key)}.` };
        case "scroll":
          await ports.computer.scroll(num(args.amount_y));
          return { ok: true, output: `Scrolled ${num(args.amount_y)}.` };
      }
    }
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
        const output = looksLikeHtml(body) ? htmlToText(body, 12000) : body.slice(0, 20000);
        return { ok: true, output };
      }
      case "web_search": {
        const query = str(args.query);
        if (!query) return { ok: false, output: "Query is required." };
        const html = await ports.http.request(
          `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`,
          { method: "POST", headers: {}, body: "" }
        );
        const results = parseDuckDuckGoResults(html);
        if (results.length === 0) {
          return { ok: true, output: "No results found." };
        }
        return {
          ok: true,
          output: results
            .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`)
            .join("\n"),
        };
      }
      case "datetime":
        return { ok: true, output: ports.clock() };
      case "shell": {
        const command = str(args.command);
        if (!command) return { ok: false, output: "Command is required." };
        const out = await ports.shell.run(command, 30);
        const parts = [
          `exit_code: ${out.exit_code ?? "killed"}`,
          `stdout:\n${out.stdout.slice(0, 10000) || "(empty)"}`,
          `stderr:\n${out.stderr.slice(0, 4000) || "(empty)"}`,
        ];
        if (out.timed_out) parts.push("(timed out)");
        return { ok: out.exit_code === 0, output: parts.join("\n") };
      }
      case "custom_tool_create": {
        if (!ports.createCustomTool) {
          return { ok: false, output: "Custom tool creation is not available." };
        }
        const toolOrError = validateNewCustomTool(args);
        if (typeof toolOrError === "string") {
          return { ok: false, output: toolOrError };
        }
        const approved = (await ports.confirm?.(name, args)) ?? false;
        if (!approved) {
          return { ok: false, output: "User declined to create this tool." };
        }
        await ports.createCustomTool(toolOrError);
        return {
          ok: true,
          output: `Tool custom:${toolOrError.name} created. You can call it now with {{param}} arguments.`,
        };
      }
      default: {
        if (name.startsWith("mcp:")) {
          if (!ports.mcp) {
            return { ok: false, output: "MCP plugins are not available." };
          }
          const [serverName, ...rest] = name.slice("mcp:".length).split(":");
          const toolName = rest.join(":");
          const server = mcpServers.find((s) => s.name === serverName);
          if (!server) {
            return { ok: false, output: `Unknown MCP server: ${serverName}` };
          }
          const output = await ports.mcp.callTool(server, toolName, args);
          return { ok: true, output: output.slice(0, 20000) };
        }
        if (name.startsWith("custom:")) {
          const toolName = name.slice("custom:".length);
          const tool = customTools.find((t) => t.name === toolName);
          if (!tool) return { ok: false, output: `Unknown custom tool: ${toolName}` };
          const url = substituteTemplate(tool.urlTemplate, args);
          if (!/^https?:\/\//.test(url)) {
            return { ok: false, output: "Custom tool URL must be http(s)." };
          }
          const body = substituteTemplate(tool.bodyTemplate, args);
          const response = await ports.http.request(url, {
            method: tool.method,
            headers: tool.headers,
            body: tool.method === "POST" ? body : "",
          });
          return { ok: true, output: response.slice(0, 20000) };
        }
        return { ok: false, output: `Unknown tool: ${name}` };
      }
    }
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : String(err) };
  }
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown): number {
  return typeof value === "number" ? value : Number(value) || 0;
}

export function validateNewCustomTool(args: Record<string, unknown>): CustomTool | string {
  const name = str(args.name).trim();
  const description = str(args.description).trim();
  const urlTemplate = str(args.urlTemplate).trim();
  const method = str(args.method, "GET").toUpperCase() === "POST" ? "POST" : "GET";
  const bodyTemplate = str(args.bodyTemplate);
  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    return `Invalid tool name "${name}": use snake_case (letters, digits, underscores).`;
  }
  if (!description) return "A description is required.";
  if (!/^https?:\/\//.test(urlTemplate)) {
    return "urlTemplate must be an absolute http(s) URL.";
  }
  return { name, description, method, urlTemplate, headers: {}, bodyTemplate };
}
