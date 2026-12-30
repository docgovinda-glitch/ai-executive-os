import { describe, expect, it } from "vitest";
import { SseParser } from "../core/sse";

describe("SseParser", () => {
  it("parses complete events", () => {
    const p = new SseParser();
    const events = p.push('data: {"a":1}\n\ndata: {"b":2}\n\n');
    expect(events.map((e) => e.data)).toEqual(['{"a":1}', '{"b":2}']);
  });

  it("buffers partial lines across chunks", () => {
    const p = new SseParser();
    expect(p.push('data: {"he')).toEqual([]);
    expect(p.push('llo":1}\n')).toHaveLength(1);
  });

  it("ignores comments and event lines", () => {
    const p = new SseParser();
    const events = p.push(": keep-alive\nevent: ping\ndata: x\n\n");
    expect(events).toHaveLength(1);
    expect(events[0].data).toBe("x");
  });

  it("strips a single leading space from values", () => {
    const p = new SseParser();
    const events = p.push("data: hello world\n\n");
    expect(events[0].data).toBe("hello world");
  });
});
