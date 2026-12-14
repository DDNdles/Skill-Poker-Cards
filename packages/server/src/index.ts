import { createSkillPokerServer } from "./server.js";

const port = Number(process.env.PORT ?? 2567);
const host = process.env.HOST ?? "0.0.0.0";

const running = await createSkillPokerServer({ port, host });
console.log(`[SkillPokerServer] Listening on ${running.baseHttpUrl} (WS: ${running.baseWsUrl})`);

const handleShutdown = async (): Promise<void> => {
  await running.shutdown();
  process.exit(0);
};

process.on("SIGINT", () => void handleShutdown());
process.on("SIGTERM", () => void handleShutdown());
