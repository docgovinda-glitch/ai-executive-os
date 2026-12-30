import { describe, expect, it } from "vitest";
import {
  DISTILL_SYSTEM_PROMPT,
  distillMessages,
  mergeKnowledge,
  parseSettings,
  settingsToJson,
} from "../core/distill";
import { DEFAULT_SETTINGS } from "../core/types";

describe("mergeKnowledge", () => {
  it("appends bullets under a new header", () => {
    const merged = mergeKnowledge("# Knowledge\n\n- existing", "- Prefers bullet points\n- Hates jargon");
    expect(merged).toContain("## Learned from conversations");
    expect(merged).toContain("- Prefers bullet points");
  });

  it("reuses the existing header", () => {
    const base = "# Knowledge\n\n## Learned from conversations\n- first";
    const merged = mergeKnowledge(base, "- second");
    expect(merged.match(/## Learned from conversations/g)).toHaveLength(1);
    expect(merged).toContain("- second");
  });

  it("skips duplicates and non-bullet lines", () => {
    const base = "# Knowledge\n\n- Prefers bullet points";
    const merged = mergeKnowledge(base, "- Prefers bullet points\njunk line\n- New fact");
    expect(merged).not.toContain("New fact\n- Prefers");
    expect(merged).toContain("- New fact");
    expect(merged).not.toContain("junk line");
    expect(merged.match(/- Prefers bullet points/g)).toHaveLength(1);
  });

  it("returns unchanged for empty distillations", () => {
    const base = "# Knowledge";
    expect(mergeKnowledge(base, "")).toBe(base);
    expect(mergeKnowledge(base, "no bullets here")).toBe(base);
  });
});

describe("distillMessages", () => {
  it("builds a transcript prompt", () => {
    const msgs = distillMessages([
      { role: "user", content: "I prefer short reports" },
      { role: "assistant", content: "Noted, short reports it is." },
    ]);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].content).toContain("User: I prefer short reports");
    expect(msgs[0].content).toContain("Assistant: Noted, short reports it is.");
    expect(DISTILL_SYSTEM_PROMPT).toContain("durable");
  });
});

describe("settings backup", () => {
  it("round-trips settings", () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      provider: "anthropic" as const,
      model: "claude-sonnet-4-5",
      apiKey: "sk-test",
      customTools: [
        {
          name: "stocks",
          description: "d",
          method: "GET" as const,
          urlTemplate: "https://x.test/{{s}}",
          headers: {},
          bodyTemplate: "",
        },
      ],
      computerControlEnabled: true,
    };
    expect(parseSettings(settingsToJson(settings))).toEqual(settings);
  });

  it("rejects invalid json and invalid providers", () => {
    expect(parseSettings("not json")).toBeNull();
    expect(parseSettings('{"provider":"skype"}')).toBeNull();
  });

  it("fills safe defaults for missing fields", () => {
    const parsed = parseSettings('{"provider":"ollama","model":"llama3.1"}');
    expect(parsed?.shellEnabled).toBe(true);
    expect(parsed?.computerControlEnabled).toBe(false);
    expect(parsed?.maxSteps).toBe(8);
    expect(parsed?.customTools).toEqual([]);
  });

  it("filters malformed custom tools", () => {
    const parsed = parseSettings(
      JSON.stringify({
        provider: "openai",
        customTools: [
          { name: "ok", urlTemplate: "https://x", description: "", method: "GET", headers: {}, bodyTemplate: "" },
          { broken: true },
        ],
      })
    );
    expect(parsed?.customTools).toHaveLength(1);
    expect(parsed?.customTools[0].name).toBe("ok");
  });
});
