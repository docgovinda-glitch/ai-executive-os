import { describe, expect, it } from "vitest";
import {
  datasetToJsonl,
  finalResponse,
  generateDataset,
  toolCallResponse,
} from "../core/training-dataset";

describe("training dataset", () => {
  it("produces the requested number of samples", () => {
    expect(generateDataset({ count: 50, seed: 1 })).toHaveLength(50);
  });

  it("is deterministic for a fixed seed", () => {
    const a = datasetToJsonl(generateDataset({ count: 30, seed: 7 }));
    const b = datasetToJsonl(generateDataset({ count: 30, seed: 7 }));
    expect(a).toBe(b);
  });

  it("tool-call samples follow the app's JSON protocol", () => {
    const samples = generateDataset({ count: 200, seed: 3 });
    const toolSamples = samples.filter((s) =>
      s.messages.some((m) => m.role === "tool")
    );
    expect(toolSamples.length).toBeGreaterThan(50);
    for (const sample of toolSamples) {
      const call = sample.messages.find((m) => m.role === "assistant" && m.content.includes('"tool"'));
      expect(call).toBeTruthy();
      const parsed = JSON.parse(call!.content);
      expect(parsed).toHaveProperty("thought");
      expect(parsed.tool).toMatch(/^(fs_|web_|datetime|shell)/);
      expect(parsed.final).toBeNull();
      const final = sample.messages[sample.messages.length - 1];
      expect(final.role).toBe("assistant");
      expect(JSON.parse(final.content).final).toBeTruthy();
    }
  });

  it("plain samples end with a final answer", () => {
    const samples = generateDataset({ count: 100, seed: 9 });
    const plain = samples.filter((s) => s.messages.length === 3);
    expect(plain.length).toBeGreaterThan(10);
    for (const sample of plain) {
      const parsed = JSON.parse(sample.messages[2].content);
      expect(parsed.final).toBeTruthy();
    }
  });

  it("serializes to valid JSONL", () => {
    const jsonl = datasetToJsonl(generateDataset({ count: 5, seed: 2 }));
    const lines = jsonl.trim().split("\n");
    expect(lines).toHaveLength(5);
    for (const line of lines) {
      const parsed = JSON.parse(line) as { messages: { role: string }[] };
      expect(parsed.messages[0].role).toBe("system");
      expect(parsed.messages[1].role).toBe("user");
    }
  });

  it("response helpers produce the exact protocol shape", () => {
    expect(JSON.parse(toolCallResponse("t", "fs_read", { path: "a.md" }))).toEqual({
      thought: "t",
      tool: "fs_read",
      args: { path: "a.md" },
      final: null,
    });
    expect(JSON.parse(finalResponse("hello"))).toEqual({
      thought: "",
      tool: null,
      args: {},
      final: "hello",
    });
  });
});
