import { SseParser } from "./sse";
import {
  type FetchLike,
  type FetchResponseLike,
  type LLMProvider,
  type LLMRequest,
  type Settings,
  DEFAULT_BASE_URLS,
} from "./types";

async function readError(res: { status: number; text: () => Promise<string> }): Promise<never> {
  const body = await res.text().catch(() => "");
  throw new Error(`LLM request failed (${res.status}): ${body.slice(0, 500)}`);
}

/**
 * Reads an SSE stream, invoking `onEvent` for each `data:` payload.
 * Falls back to a full-body read when the response has no streaming body.
 * Returns the complete raw text.
 */
async function consumeStream(
  res: FetchResponseLike,
  onEvent: (data: string) => void,
  onFallbackText?: (text: string) => void
): Promise<string> {
  if (!res.body?.getReader) {
    const text = await res.text();
    if (onFallbackText) onFallbackText(text);
    else onEvent(text);
    return text;
  }
  const reader = res.body.getReader();
  const parser = new SseParser();
  const decoder = new TextDecoder();
  let raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    raw += chunk;
    for (const event of parser.push(chunk)) {
      onEvent(event.data);
    }
  }
  return raw;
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
    protected readonly settings: Settings,
    private readonly fetchLike: FetchLike
  ) {}

  async complete(request: LLMRequest): Promise<string> {
    const base =
      this.settings.baseUrl || DEFAULT_BASE_URLS[this.settings.provider] || DEFAULT_BASE_URLS.openai;
    const streaming = Boolean(request.onDelta);
    const res = await this.fetchLike(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(this.settings.apiKey ? { Authorization: `Bearer ${this.settings.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.settings.model,
        temperature: request.temperature ?? 0.2,
        max_tokens: request.maxTokens ?? 2048,
        stream: streaming,
        messages: [
          { role: "system", content: `${request.system}\n\n${toolBlock(request)}` },
          ...request.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
    });
    if (!res.ok) await readError(res);
    if (!streaming) {
      const data = JSON.parse(await res.text()) as {
        choices: { message: { content: string } }[];
      };
      return data.choices[0].message.content;
    }
    let full = "";
    await consumeStream(res, (data) => {
      if (data === "[DONE]") return;
      try {
        const parsed = JSON.parse(data) as {
          choices?: { delta?: { content?: string } }[];
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          request.onDelta?.(delta);
        }
      } catch {
        /* ignore malformed keep-alive lines */
      }
    });
    return full;
  }
}

export class AnthropicProvider implements LLMProvider {
  readonly name: string = "anthropic";
  constructor(
    private readonly settings: Settings,
    private readonly fetchLike: FetchLike
  ) {}

  async complete(request: LLMRequest): Promise<string> {
    const base = this.settings.baseUrl || DEFAULT_BASE_URLS.anthropic;
    const streaming = Boolean(request.onDelta);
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
        stream: streaming,
        system: `${request.system}\n\n${toolBlock(request)}`,
        messages: request.messages.map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.content,
        })),
      }),
    });
    if (!res.ok) await readError(res);
    if (!streaming) {
      const data = JSON.parse(await res.text()) as {
        content: { type: string; text?: string }[];
      };
      return data.content
        .filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("");
    }
    let full = "";
    await consumeStream(res, (data) => {
      try {
        const parsed = JSON.parse(data) as {
          type?: string;
          delta?: { type?: string; text?: string };
        };
        const text =
          parsed.type === "content_block_delta" && parsed.delta?.type === "text_delta"
            ? parsed.delta.text
            : undefined;
        if (text) {
          full += text;
          request.onDelta?.(text);
        }
      } catch {
        /* ignore ping events and malformed lines */
      }
    });
    return full;
  }
}

export class OllamaProvider extends OpenAIProvider {
  override readonly name: string = "ollama";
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
