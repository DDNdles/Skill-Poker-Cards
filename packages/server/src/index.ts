import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createSkillPokerServer } from "./server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const serveClientFlag = process.env.SERVE_CLIENT === "1" || process.env.SERVE_CLIENT === "true";
const explicitDistDir = process.env.CLIENT_DIST_DIR?.trim();
const clientDistDir =
  explicitDistDir || (serveClientFlag ? path.resolve(__dirname, "../../client/dist") : undefined);

const port = Number(process.env.PORT ?? 2567);
const host = process.env.HOST?.trim() || (clientDistDir ? "::" : "0.0.0.0");

function collectReachableUrls(boundHost: string, actualPort: number): {
  ipv4: Array<{ iface: string; url: string }>;
  ipv6: Array<{ iface: string; url: string }>;
} {
  const ipv4: Array<{ iface: string; url: string }> = [];
  const ipv6: Array<{ iface: string; url: string }> = [];
  const supportsV6 = boundHost === "::" || boundHost.includes(":");
  const interfaces = os.networkInterfaces();

  for (const [iface, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    const isVirtual = /wsl|vethernet|hyper-v|vmware|virtualbox|docker|loopback|本地连接\*/i.test(
      iface,
    );
    for (const entry of entries) {
      if (entry.internal) continue;
      if (entry.family === "IPv4") {
        if (entry.address.startsWith("169.254.")) continue;
        if (isVirtual) continue;
        ipv4.push({ iface, url: `http://${entry.address}:${actualPort}` });
      } else if (entry.family === "IPv6" && supportsV6) {
        const lower = entry.address.toLowerCase();
        if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) continue;
        if (isVirtual) continue;
        ipv6.push({ iface, url: `http://[${entry.address}]:${actualPort}` });
      }
    }
  }

  return { ipv4, ipv6 };
}

const running = await createSkillPokerServer({ port, host, clientDistDir });
console.log(
  `[SkillPokerServer] Listening on ${running.baseHttpUrl} (bind=${running.host}, WS=${running.baseWsUrl})`,
);

if (clientDistDir) {
  if (!running.servingClient) {
    console.warn(
      `[SkillPokerServer] Warning: client dist not found at ${clientDistDir}. Run "pnpm build:web" first.`,
    );
  } else {
    const { ipv4, ipv6 } = collectReachableUrls(running.host, running.port);
    console.log("");
    console.log("============================================================");
    console.log("  《技能斗地主》校园网 / 局域网联机服务器已就绪（单端口）");
    console.log("============================================================");
    console.log(`  本机打开:          http://localhost:${running.port}`);
    for (const item of ipv4) {
      console.log(`  同网段/校园网IPv4: ${item.url}   (${item.iface})`);
    }
    for (const item of ipv6) {
      console.log(`  校园网/公网IPv6:   ${item.url}   (${item.iface})`);
    }
    console.log("------------------------------------------------------------");
    console.log("  同学点开链接 -> 选「多人联机」-> 输入 6 位房间号即可一起玩");
    console.log(
      `  若同学连不上，请以管理员运行: .\\scripts\\allow-firewall.ps1 -Port ${running.port}`,
    );
    console.log("  按 Ctrl+C 关闭服务器");
    console.log("============================================================");
    console.log("");
  }
}

const handleShutdown = async (): Promise<void> => {
  await running.shutdown();
  process.exit(0);
};

process.on("SIGINT", () => void handleShutdown());
process.on("SIGTERM", () => void handleShutdown());
