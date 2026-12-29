export interface SseEvent {
  event: string;
  data: string;
}

/**
 * Incremental Server-Sent-Events parser. Feed it raw text chunks as they
 * arrive; it buffers partial lines and yields complete events.
 */
export class SseParser {
  private buffer = "";
  private pendingEvent = "message";

  push(chunk: string): SseEvent[] {
    this.buffer += chunk;
    const events: SseEvent[] = [];
    let sep: number;
    while ((sep = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, sep);
      this.buffer = this.buffer.slice(sep + 1);
      if (line.startsWith(":") || line === "") continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") {
        this.pendingEvent = value;
      } else if (field === "data") {
        events.push({ event: this.pendingEvent, data: value });
        this.pendingEvent = "message";
      }
    }
    return events;
  }
}

export function decodeChunks(
  chunks: Uint8Array[],
  decoder = new TextDecoder()
): string[] {
  return chunks.map((c) => decoder.decode(c, { stream: true }));
}
