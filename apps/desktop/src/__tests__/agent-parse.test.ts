import { describe, expect, it } from "vitest";
import { parseAgentResponse } from "../core/agent";

describe("parseAgentResponse", () => {
  it("parses a clean JSON response with a final answer", () => {
    const r = parseAgentResponse('{"thought":"t","tool":null,"args":{},"final":"Hello!"}');
    expect(r.final).toBe("Hello!");
    expect(r.tool).toBeNull();
  });

  it("parses a tool call", () => {
    const r = parseAgentResponse(
      '{"thought":"need files","tool":"fs_list","args":{"path":"."},"final":null}'
    );
    expect(r.tool).toBe("fs_list");
    expect(r.args).toEqual({ path: "." });
    expect(r.final).toBeNull();
  });

  it("extracts JSON from markdown fences", () => {
    const r = parseAgentResponse('```json\n{"final":"fenced"}\n```');
    expect(r.final).toBe("fenced");
  });

  it("falls back to plain text as final answer", () => {
    const r = parseAgentResponse("Just answer directly.");
    expect(r.final).toBe("Just answer directly.");
  });

  it("treats string null tool as no tool", () => {
    const r = parseAgentResponse('{"tool":"null","final":"ok"}');
    expect(r.tool).toBeNull();
  });
});
