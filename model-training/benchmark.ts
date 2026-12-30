/**
 * Micro-benchmarks for AI Executive OS hot paths.
 * Run: npx tsx model-training/benchmark.ts (from apps/desktop, adjust paths)
 * Uses fake providers/ports so no network or IO is involved.
 */

import { parseAgentResponse, runAgent, SYSTEM_PROMPT } from "../apps/desktop/src/core/agent";
import { SseParser } from "../apps/desktop/src/core/sse";
import { htmlToText } from "../apps/desktop/src/core/html";
import { parseDuckDuckGoResults } from "../apps/desktop/src/core/tools";
import { generateDataset } from "../apps/desktop/src/core/training-dataset";

function bench(name: string, iterations: number, fn: () => void | Promise<void>): Promise<void> {
  // warmup
  fn();
  const times: number[] = [];
  return (async () => {
    for (let i = 0; i < iterations; i++) {
      const start = performance.now();
      await fn();
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const p50 = times[Math.floor(iterations / 2)];
    const p95 = times[Math.floor(iterations * 0.95)];
    const mean = times.reduce((a, b) => a + b, 0) / iterations;
    console.log(
      `${name.padEnd(46)} p50 ${p50.toFixed(3)}ms  p95 ${p95.toFixed(3)}ms  mean ${mean.toFixed(3)}ms`
    );
  })();
}

function fakePorts() {
  const files: Record<string, string> = { "notes.md": "quarterly numbers" };
  return {
    fs: {
      async list() {
        return [{ name: "notes.md", is_dir: false, size: 18 }];
      },
      async read(path: string) {
        return files[path] ?? "";
      },
      async write(path: string, c: string) {
        files[path] = c;
      },
      async search(p: string, q: string) {
        return Object.values(files)[0]?.toLowerCase().includes(q.toLowerCase()) ? ["notes.md"] : [];
      },
    },
    http: {
      async fetch() {
        return "<html><body>page</body></html>";
      },
      async request() {
        return "";
      },
    },
    shell: {
      async run() {
        return { exit_code: 0, stdout: "ok", stderr: "", timed_out: false, duration_ms: 1 };
      },
    },
    clock: () => "2026-01-01T00:00:00.000Z",
  };
}

const SAMPLE_HTML = `<!doctype html><html><head><style>${".c{color:red}".repeat(500)}</style>
<script>${"var x=1;".repeat(500)}</script></head><body><nav>${"menu ".repeat(200)}</nav>
<main><h2>Strategy</h2><p>${"Real content here with substance. ".repeat(400)}</p>
<ul>${"<li>Grow revenue</li>".repeat(50)}</ul></main><footer>${"copyright ".repeat(100)}</footer></body></html>`;

async function main() {
  console.log(`system prompt length: ${SYSTEM_PROMPT.length} chars\n`);

  await bench("agent JSON loop (3 tool steps + final)", 50, async () => {
    const responses = [
      '{"thought":"t","tool":"fs_read","args":{"path":"notes.md"},"final":null}',
      '{"thought":"t","tool":"fs_search","args":{"path":".","query":"numbers"},"final":null}',
      '{"thought":"t","tool":"fs_list","args":{"path":"."},"final":null}',
      '{"thought":"","tool":null,"args":{},"final":"done"}',
    ];
    let i = 0;
    const provider = {
      name: "fake",
      async complete() {
        return responses[Math.min(i++, responses.length - 1)];
      },
    };
    i = 0;
    await runAgent(provider as never, [{ role: "user", content: "go" }], fakePorts() as never, {
      nativeTools: false,
    });
  });

  await bench("parseAgentResponse (clean json)", 10000, () => {
    parseAgentResponse('{"thought":"t","tool":null,"args":{},"final":"hello"}');
  });

  await bench("parseAgentResponse (fenced + noisy)", 10000, () => {
    parseAgentResponse('```json\n{"thought":"t","tool":"fs_read","args":{"path":"x"},"final":null}\n```');
  });

  await bench("SSE parse (1000 chunks)", 200, () => {
    const parser = new SseParser();
    for (let i = 0; i < 1000; i++) {
      parser.push(`data: {"choices":[{"delta":{"content":"tok${i}"}}]}\n\n`);
    }
  });

  await bench("htmlToText (120KB realistic page)", 100, () => {
    htmlToText(SAMPLE_HTML, 12000);
  });

  await bench("DDG results parse (20 results)", 5000, () => {
    let html = "";
    for (let i = 0; i < 20; i++) {
      html += `<a class="result-link" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F${i}">Result ${i}</a><td class="result-snippet">Snippet ${i}</td>`;
    }
    parseDuckDuckGoResults(html);
  });

  await bench("dataset generation (2000 samples)", 5, () => {
    generateDataset({ count: 2000, seed: 42 });
  });

  console.log("\nAll benchmarks complete.");
}

main();
