/**
 * Dataset generator CLI for the AI Executive OS fine-tune.
 *
 * Usage:
 *   npx tsx model-training/generate.ts --count 2000 --out model-training/dataset.jsonl
 *
 * Generates chat samples in the app's JSON tool-calling protocol using the
 * same pure generator the test-suite covers (apps/desktop/src/core/training-dataset.ts).
 */
import { writeFileSync } from "node:fs";
import { datasetToJsonl, generateDataset } from "../apps/desktop/src/core/training-dataset";

function parseArgs(argv: string[]): { count: number; seed: number; out: string } {
  const args = { count: 2000, seed: 42, out: "model-training/dataset.jsonl" };
  for (let i = 2; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, "");
    const value = argv[i + 1];
    if (key === "count") args.count = Number(value) || args.count;
    if (key === "seed") args.seed = Number(value) || args.seed;
    if (key === "out") args.out = value;
  }
  return args;
}

const args = parseArgs(process.argv);
const samples = generateDataset({ count: args.count, seed: args.seed });
writeFileSync(args.out, datasetToJsonl(samples));
console.log(`Wrote ${samples.length} samples to ${args.out}`);
