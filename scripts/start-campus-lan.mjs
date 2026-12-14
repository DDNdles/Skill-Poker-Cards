#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
let skipBuild = args.includes("--no-build");
let port = process.env.PORT ?? "2567";

for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--port" && args[i + 1]) {
    port = args[i + 1];
    i += 1;
  } else if (args[i]?.startsWith("--port=")) {
    port = args[i].slice("--port=".length);
  }
}

const clientIndexPath = path.join(rootDir, "packages/client/dist/index.html");
const serverEntryPath = path.join(rootDir, "packages/server/dist/index.js");

if (!fs.existsSync(clientIndexPath) || !fs.existsSync(serverEntryPath)) {
  skipBuild = false;
}

if (!skipBuild) {
  console.log("[LAN] Building game-core, client, and server...");
  const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  const buildResult = spawnSync(pnpmCmd, ["build"], {
    cwd: rootDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (buildResult.status !== 0) {
    process.exit(buildResult.status ?? 1);
  }
}

const serverProc = spawn(process.execPath, [serverEntryPath], {
  cwd: rootDir,
  stdio: "inherit",
  env: {
    ...process.env,
    SERVE_CLIENT: "1",
    HOST: process.env.HOST ?? "::",
    PORT: String(port),
    CLIENT_DIST_DIR: path.join(rootDir, "packages/client/dist"),
  },
});

const forwardSignal = (signal) => {
  if (!serverProc.killed) {
    serverProc.kill(signal);
  }
};

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

serverProc.on("exit", (code) => {
  process.exit(code ?? 0);
});
