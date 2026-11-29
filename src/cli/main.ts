import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvFile } from "../startup/env.js";
import { parseLogDays } from "../startup/log-archive.js";
import { runLauncher } from "./launcher.js";

// The checkout this executable lives in, whatever the current folder.
const root = fileURLToPath(new URL("../..", import.meta.url));
loadEnvFile(root);

let logDays: number;
try {
  logDays = parseLogDays(process.env.FORGEQUOR_LOG_DAYS);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

const interrupt = new AbortController();
process.on("SIGINT", () => interrupt.abort());

const code = await runLauncher(process.argv.slice(2), {
  // The same entry point as `npm start`, through the checkout's tsx.
  server: { command: join(root, "node_modules", ".bin", "tsx"), args: ["src/main.ts"], cwd: root },
  recordsDir: join(homedir(), ".forgequor"),
  logDays,
  port: Number(process.env.FORGEQUOR_PORT ?? 4170),
  out: (line) => console.log(line),
  signal: interrupt.signal,
  openUrl: (url) =>
    new Promise<void>((resolve) => {
      execFile("open", [url], (err) => {
        if (err) console.log(`Could not open the browser: ${err.message}`);
        resolve();
      });
    }),
  readBranch: () =>
    new Promise<string>((resolve) =>
      execFile("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: root }, (err, stdout) =>
        resolve(err ? "unknown" : stdout.trim()),
      ),
    ),
});
process.exit(code);
