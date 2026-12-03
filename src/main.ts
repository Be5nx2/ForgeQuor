import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createGhCodeHost } from "./codehost/gh.js";
import { backfillConsumption } from "./forge/consumption.js";
import { createForge } from "./forge/forge.js";
import { notifierFromEnv } from "./forge/notifier.js";
import { readCatalog } from "./runner/catalog.js";
import { createClaudeRunner } from "./runner/claude.js";
import { createCodexRunner } from "./runner/codex.js";
import { createServer } from "./http/server.js";
import { killAllProcessGroups } from "./process-group.js";
import { envEffortFaults, seatSettingsFromEnv } from "./forge/seats.js";
import { loadEnvFile } from "./startup/env.js";
import { archiveLog, msUntilNextMidnight, parseLogDays } from "./startup/log-archive.js";
import { checkTools } from "./startup/preflight.js";
import { createPool, DEFAULT_DATABASE_URL, migrate } from "./store/db.js";

const root = fileURLToPath(new URL("..", import.meta.url));
if (loadEnvFile(root)) console.log("Settings read from .env");
const databaseUrl = process.env.FORGEQUOR_DATABASE_URL ?? DEFAULT_DATABASE_URL;
const port = Number(process.env.FORGEQUOR_PORT ?? 4170);

console.log("Starting PostgreSQL (docker compose)...");
try {
  execFileSync("docker", ["compose", "up", "-d", "--wait", "postgres"], { cwd: root, stdio: "inherit" });
} catch {
  console.error("Could not start PostgreSQL: is Docker (OrbStack) installed and running?");
  process.exit(1);
}

console.log("Building the UI...");
execFileSync("npm", ["run", "build:web", "--silent"], { cwd: root, stdio: "inherit" });

const pool = createPool(databaseUrl);
const applied = await migrate(pool);
console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : "Database up to date.");
// The attempts recorded before their Consumption was stored get it once from their logs (sc-01).
const counted = await backfillConsumption(pool);
if (counted) console.log(`Counted the Consumption of ${counted} earlier Step attempts.`);

const tools = await checkTools();
for (const t of tools) console.log(`${t.status === "ok" ? "✓" : "✗"} ${t.tool}: ${t.detail}`);

// What each Runner's CLI offers (models, effort levels), read once; a failing reading falls back to the built-in list.
const catalog = await readCatalog();
for (const [runner, entry] of Object.entries(catalog)) console.log(`${runner}: ${entry.models.length} models, efforts ${entry.efforts.join(", ")}${entry.fallback ? " (built-in list)" : ""}`);

// An effort the environment holds that its Seat cannot run is refused now, not halfway through a Run.
const envSeats = seatSettingsFromEnv(process.env);
const faults = envEffortFaults(envSeats, catalog);
if (faults.length) {
  for (const fault of faults) console.error(fault);
  process.exit(1);
}

/** A setting in minutes as milliseconds; unset leaves the default, and a bad value is refused. */
function minutesAsMs(name: string): number | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  const minutes = Number(raw);
  if (!Number.isFinite(minutes) || minutes <= 0) {
    console.error(`${name} must be a positive number of minutes, got "${raw}".`);
    process.exit(1);
  }
  return minutes * 60_000;
}

/** A setting in days; unset leaves the default, and a bad value is refused. */
function archiveDays(): number | undefined {
  const raw = process.env.FORGEQUOR_ARCHIVE_DAYS;
  if (!raw) return undefined;
  const days = Number(raw);
  if (!Number.isFinite(days) || days <= 0) {
    console.error(`FORGEQUOR_ARCHIVE_DAYS must be a positive number of days, got "${raw}".`);
    process.exit(1);
  }
  return days;
}

/** FORGEQUOR_LOG_DAYS, or a refusal at startup. */
function logDays(): number {
  try {
    return parseLogDays(process.env.FORGEQUOR_LOG_DAYS);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
const keepLogDays = logDays();

const forge = createForge({
  pool,
  runner: createClaudeRunner(),
  artistRunner: createCodexRunner(),
  codeHost: createGhCodeHost(),
  // A macOS notification when a Run needs the human; FORGEQUOR_NOTIFICATIONS=off silences it.
  notifier: notifierFromEnv(process.env),
  worktreesRoot: process.env.FORGEQUOR_WORKTREES ?? join(homedir(), ".forgequor", "worktrees"),
  // FORGEQUOR_<SEAT>_RUNNER and FORGEQUOR_<SEAT>_MODEL per Agent seat, such as FORGEQUOR_DEVELOPER_MODEL or FORGEQUOR_REVIEWER_B_RUNNER.
  seats: envSeats,
  catalog,
  stepTimeoutMs: minutesAsMs("FORGEQUOR_STEP_TIMEOUT_MINUTES"),
  checkTimeoutMs: minutesAsMs("FORGEQUOR_CHECK_TIMEOUT_MINUTES"),
  // Archived Runs are deleted after FORGEQUOR_ARCHIVE_DAYS days (default 60).
  archiveDays: archiveDays(),
  // Dogfood Exports go to FORGEQUOR_DOGFOOD_FOLDER (relative to the Forgequor checkout), default docs/dogfood/.
  dogfoodExportFolder: resolve(root, process.env.FORGEQUOR_DOGFOOD_FOLDER ?? join("docs", "dogfood")),
});
const POLL_MS = Number(process.env.FORGEQUOR_PR_POLL_SECONDS ?? 60) * 1000;
// Runs that were Running restart their Step, Queued Runs start, Approved Runs are followed again.
forge.recoverAfterRestart().catch((e) => console.error("Recovery after restart failed:", e));
// Archived Runs older than FORGEQUOR_ARCHIVE_DAYS are deleted now and every 24 hours.
forge.startPurging().catch((e) => console.error("Purging the archived Runs failed:", e));
// Claude's Quota is read now and every 5 minutes (and after each of its Steps), at no cost to it.
forge.startQuotaReading().catch((e) => console.error("Reading the Quota failed:", e));
setInterval(() => {
  forge.checkPullRequests().catch((e) => console.error("Pull request check failed:", e));
  forge.resumePausedRuns().catch((e) => console.error("Resuming Paused Runs failed:", e));
}, POLL_MS).unref();
// Started by `forgequor start`, the server archives its log at each local midnight (`npm start` has no log file: nothing to do).
// The variable is not passed on to the Agents and Checks, which inherit this environment.
const logFile = process.env.FORGEQUOR_LOG_FILE;
delete process.env.FORGEQUOR_LOG_FILE;
if (logFile) {
  const archiveDir = join(dirname(logFile), "logs");
  const scheduleArchive = (): void => {
    setTimeout(() => {
      try {
        archiveLog({ logFile, archiveDir, keepDays: keepLogDays, now: new Date() });
      } catch (e) {
        console.error("Archiving the log failed:", e);
      }
      scheduleArchive();
    }, msUntilNextMidnight(new Date())).unref();
  };
  scheduleArchive();
}
const app = await createServer({ forge, tools, webRoot: `${root}web/dist` });
await app.listen({ host: "127.0.0.1", port });
console.log(`Forgequor on http://127.0.0.1:${port}`);

// Agents and Checks run in their own process groups, so they would outlive Forgequor: end them with it.
process.on("exit", killAllProcessGroups);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));
