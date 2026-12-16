import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const trainingDirectory = dirname(fileURLToPath(import.meta.url));
const argumentsByName = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const argument = process.argv[index];
  if (argument.startsWith("--")) {
    argumentsByName.set(argument.slice(2), process.argv[index + 1]);
    index += 1;
  }
}

const modelPath = resolve(
  trainingDirectory,
  argumentsByName.get("model") ?? "models/medium.json",
);
const outputPath = resolve(
  trainingDirectory,
  argumentsByName.get("output") ?? "../src/ai/trained-policy.ts",
);
const model = JSON.parse(readFileSync(modelPath, "utf8"));
if (
  model.version !== 1 ||
  !Number.isFinite(model.temperature) ||
  !Array.isArray(model.weights) ||
  model.weights.length !== 9 ||
  model.weights.some((weight) => !Number.isFinite(weight))
) {
  throw new Error(`Invalid medium policy model at ${modelPath}`);
}

const source = [
  "import type { AIPlayPolicy } from \"./index.js\";",
  "",
  "export const MEDIUM_AI_POLICY: AIPlayPolicy = {",
  "  version: 1,",
  `  temperature: ${model.temperature},`,
  "  weights: [",
  ...model.weights.map((weight) => `    ${Number(weight.toFixed(8))},`),
  "  ],",
  "};",
  "",
].join("\n");

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, source, "utf8");
process.stdout.write(`Exported medium policy to ${outputPath}\n`);
