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
  argumentsByName.get("model") ?? "models/characters/character-policies.json",
);
const outputPath = resolve(
  trainingDirectory,
  argumentsByName.get("output") ?? "../src/ai/character-policies.ts",
);
const model = JSON.parse(readFileSync(modelPath, "utf8"));
if (!model.policies || typeof model.policies !== "object") {
  throw new Error(`Invalid character policy model at ${modelPath}`);
}

const characters = Object.keys(model.policies).sort();
if (characters.length !== 14) {
  throw new Error(`Expected 14 character policies, received ${characters.length}`);
}
for (const character of characters) {
  const policy = model.policies[character];
  if (
    policy.version !== 1 ||
    !Number.isFinite(policy.temperature) ||
    !Array.isArray(policy.weights) ||
    policy.weights.length !== 9 ||
    policy.weights.some((weight) => !Number.isFinite(weight))
  ) {
    throw new Error(`Invalid policy for ${character}`);
  }
}

const source = [
  'import type { AIPlayPolicy } from "./index.js";',
  'import type { CharacterId } from "../types.js";',
  "",
  "export const CHARACTER_AI_POLICIES: Readonly<Record<CharacterId, AIPlayPolicy>> = {",
  ...characters.flatMap((character) => {
    const policy = model.policies[character];
    return [
      `  ${character}: {`,
      "    version: 1,",
      `    temperature: ${Number(policy.temperature.toFixed(8))},`,
      "    weights: [",
      ...policy.weights.map((weight) => `      ${Number(Number(weight).toFixed(8))},`),
      "    ],",
      "  },",
    ];
  }),
  "};",
  "",
].join("\n");

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, source, "utf8");
process.stdout.write(`Exported ${characters.length} character policies to ${outputPath}\n`);
