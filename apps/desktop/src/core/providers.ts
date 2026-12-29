import {
  type FetchLike,
  type LLMProvider,
  type LLMRequest,
  type Settings,
  DEFAULT_BASE_URLS,
} from "./types";

async function readError(res: { status: number; text: () => Promise<string> }): Promise<never> {
  const body = await res.text().catch(() => "");
  throw new Error(`LLM request failed (${res.status}): ${body.slice(0, 500)}`);
}

function toolBlock(request: LLMRequest): string {
  if (request.tools.length === 0) return "No tools are available.";
  const lines = request.tools.map(
    (t) => `- ${t.name}: ${t.description}\n  parameters: ${JSON.stringify(t.parameters)}`
  );
  return [
    "You can use tools. Respond with ONLY a single JSON object, no markdown fences:",
    `{ "thought": "<brief reasoning>", "tool": "<tool name or null>", "args": { ... }, "final": "<answer to the user, or null>" }`,
    "Rules: use a tool when it helps; set final when you can answer the user directly.",
    "Tools:",
    ...lines,
  ].join("\n");
}

export class OpenAIProvider implements LLMProvider {
  readonly name: string = "openai";
  constructor(
    private readonly settings: Settings,
    private readonly fetchLike: FetchLike
  ) {}

  async complete(request: LLMRequest): Promise<string> {
    const base = this.settings.baseUrl || DEFAULT_BASE_URLS[this.settings.provider] || DEFAULT_BASE_URLS.openai;
    const res = await this.fetchLike(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.settings.apiKey}`,
      },
      body: JSON.stringify({
        model: this.settings.model,
        temperature: request.temperature ?? 0.2,
        max_tokens: request.maxTokens ?? 2048,
        messages: [
          { role: "system", content: `${request.system}\n\n${toolBlock(request)}` },
          ...request.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
    });
    if (!res.ok) await readError(res);
    const data = JSON.parse(await res.text()) as {
      choices: { message: { content: string } }[];
    };
    return data.choices[0].message.content;
  }
}

export class AnthropicProvider implements LLMProvider {
  readonly name = "anthropic";
  constructor(
    private readonly settings: Settings,
    private readonly fetchLike: FetchLike
  ) {}

  async complete(request: LLMRequest): Promise<string> {
    const base = this.settings.baseUrl || DEFAULT_BASE_URLS.anthropic;
    const res = await this.fetchLike(`${base}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.settings.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.settings.model,
        max_tokens: request.maxTokens ?? 2048,
        temperature: request.temperature ?? 0.2,
        system: `${request.system}\n\n${toolBlock(request)}`,
        messages: request.messages
          .filter((m) => m.role !== "tool" || true)
          .map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })),
      }),
    });
    if (!res.ok) await readError(res);
    const data = JSON.parse(await res.text()) as {
      content: { type: string; text?: string }[];
    };
    return data.content
      .filter((c) => c.type === "text")
      .map((c) => c.text)
      .join("");
  }
}

export class OllamaProvider extends OpenAIProvider {
  override readonly name = "ollama";
  constructor(settings: Settings, fetchLike: FetchLike) {
    super({ ...settings, apiKey: settings.apiKey || "ollama" }, fetchLike);
  }
}

export function createProvider(settings: Settings, fetchLike: FetchLike): LLMProvider {
  switch (settings.provider) {
    case "anthropic":
      return new AnthropicProvider(settings, fetchLike);
    case "ollama":
      return new OllamaProvider(settings, fetchLike);
    default:
      return new OpenAIProvider(settings, fetchLike);
  }
}
