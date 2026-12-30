import { describe, expect, it, vi } from "vitest";
import { FallbackProvider, createProviderWithFallback } from "../core/fallback";
import type { LLMProvider, NativeRequest, NativeResult, Settings } from "../core/types";

const baseSettings: Settings = {
  provider: "openai",
  model: "gpt-4o-mini",
  apiKey: "sk-test",
  baseUrl: "",
  maxSteps: 4,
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

function stub(name: string, impl: { complete?: () => Promise<string>; completeNative?: () => Promise<NativeResult> }): LLMProvider {
  return {
    name,
    complete: impl.complete ?? (async () => `${name} answer`),
    ...(impl.completeNative
      ? { completeNative: async (_req: NativeRequest) => impl.completeNative!() }
      : {}),
  };
}

describe("FallbackProvider", () => {
  it("uses the primary provider when it works", async () => {
    const primary = stub("primary", { complete: async () => "primary answer" });
    const fallback = stub("fallback", {});
    const provider = new FallbackProvider(primary, fallback);
    expect(await provider.complete({} as never)).toBe("primary answer");
    expect(provider.usingFallback()).toBe(false);
  });

  it("falls back when the primary fails", async () => {
    const primary = stub("primary", {
      complete: async () => {
        throw new Error("cloud outage");
      },
    });
    const fallback = stub("fallback", { complete: async () => "local answer" });
    const provider = new FallbackProvider(primary, fallback);
    expect(await provider.complete({} as never)).toBe("local answer");
    expect(provider.usingFallback()).toBe(true);
  });

  it("recovers to the primary after a fallback", async () => {
    let failing = true;
    const primary = stub("primary", {
      complete: async () => {
        if (failing) throw new Error("down");
        return "primary back";
      },
    });
    const provider = new FallbackProvider(primary, stub("fallback", {}));
    await provider.complete({} as never);
    failing = false;
    expect(await provider.complete({} as never)).toBe("primary back");
    expect(provider.usingFallback()).toBe(false);
  });

  it("throws the primary error when the fallback also fails", async () => {
    const primary = stub("primary", {
      complete: async () => {
        throw new Error("primary broke");
      },
    });
    const fallback = stub("fallback", {
      complete: async () => {
        throw new Error("fallback broke");
      },
    });
    const provider = new FallbackProvider(primary, fallback);
    await expect(provider.complete({} as never)).rejects.toThrow("primary broke");
  });

  it("falls back in native mode too", async () => {
    const primary = stub("primary", {
      completeNative: async () => {
        throw new Error("native down");
      },
    });
    const fallback = stub("fallback", {
      completeNative: async () => ({ content: "native local", toolCalls: [] }),
    });
    const provider = new FallbackProvider(primary, fallback);
    const result = await provider.completeNative!({} as never);
    expect(result.content).toBe("native local");
    expect(provider.usingFallback()).toBe(true);
  });
});

describe("createProviderWithFallback", () => {
  it("returns the primary provider when no fallback is configured", async () => {
    const provider = createProviderWithFallback(baseSettings, vi.fn() as never, undefined);
    expect(provider.name).toBe("openai");
  });

  it("wires a fallback provider when configured", async () => {
    const provider = createProviderWithFallback(baseSettings, vi.fn() as never, {
      provider: "ollama",
      model: "llama3.1",
    });
    expect(provider.name).toBe("openai+ollama");
    expect(provider).toBeInstanceOf(FallbackProvider);
  });
});
