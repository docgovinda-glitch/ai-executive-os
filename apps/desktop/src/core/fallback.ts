import type {
  FetchLike,
  LLMProvider,
  LLMRequest,
  NativeRequest,
  NativeResult,
} from "./types";
import { createProvider } from "./providers";

/**
 * A provider that tries the primary provider first and falls back to a
 * secondary one (typically a local Ollama model) when the primary fails
 * after its retries. Implements the fallback chain promised in the
 * system overview: cloud outages degrade to local inference.
 */
export class FallbackProvider implements LLMProvider {
  readonly name: string;
  private readonly primary: LLMProvider;
  private readonly fallback: LLMProvider;
  private active: "primary" | "fallback" = "primary";

  constructor(primary: LLMProvider, fallback: LLMProvider) {
    this.name = `${primary.name}+${fallback.name}`;
    this.primary = primary;
    this.fallback = fallback;
  }

  /** Whether the last request was served by the fallback provider. */
  usingFallback(): boolean {
    return this.active === "fallback";
  }

  async complete(request: LLMRequest): Promise<string> {
    try {
      const result = await this.primary.complete(request);
      this.active = "primary";
      return result;
    } catch (primaryError) {
      try {
        const result = await this.fallback.complete(request);
        this.active = "fallback";
        return result;
      } catch {
        throw primaryError;
      }
    }
  }

  async completeNative(request: NativeRequest): Promise<NativeResult> {
    if (!this.primary.completeNative || !this.fallback.completeNative) {
      return this.complete(request as unknown as LLMRequest).then((content) => ({
        content,
        toolCalls: [],
      }));
    }
    try {
      const result = await this.primary.completeNative(request);
      this.active = "primary";
      return result;
    } catch (primaryError) {
      try {
        const result = await this.fallback.completeNative(request);
        this.active = "fallback";
        return result;
      } catch {
        throw primaryError;
      }
    }
  }
}

export interface FallbackSettings {
  provider: "openai" | "anthropic" | "ollama";
  model: string;
  baseUrl?: string;
}

/**
 * Builds the app provider with fallback wiring: primary from the main
 * settings, fallback from its own mini-settings (usually Ollama local).
 */
export function createProviderWithFallback(
  primarySettings: Parameters<typeof createProvider>[0],
  fetchLike: FetchLike,
  fallback?: FallbackSettings
): LLMProvider {
  const primary = createProvider(primarySettings, fetchLike);
  if (!fallback || !fallback.model) return primary;
  const fallbackProvider = createProvider(
    {
      ...primarySettings,
      provider: fallback.provider,
      model: fallback.model,
      baseUrl: fallback.baseUrl ?? "",
      apiKey: fallback.provider === "ollama" ? "" : primarySettings.apiKey,
    },
    fetchLike
  );
  return new FallbackProvider(primary, fallbackProvider);
}
