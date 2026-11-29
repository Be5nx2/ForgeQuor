import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { archiveLog, DEFAULT_LOG_DAYS } from "../startup/log-archive.js";

/** What the launcher needs from the outside, so tests can run it against a fake server in a temporary folder. */
export interface LauncherDeps {
  /** The command that runs the server in the foreground (the same entry point as `npm start`). */
  server: { command: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv };
  /** The folder holding `forgequor.pid` and `forgequor.log` (`~/.forgequor`). */
  recordsDir: string;
  port: number;
  /** Where the human-readable text goes. */
  out: (line: string) => void;
  /** Waits between two readings; defaults to a timer. */
  sleep?: (ms: number) => Promise<void>;
  /** How long `start` waits for the health route before giving up (default 2 minutes). */
  startTimeoutMs?: number;
  /** How long `stop` waits after SIGTERM before it kills the group (default 15 seconds). */
  stopGraceMs?: number;
  /** The branch the checkout is on. */
  readBranch: () => Promise<string> | string;
  /** Opens a URL in the human's browser (macOS `open <url>`). */
  openUrl: (url: string) => Promise<void> | void;
  /** Days an archived log is kept (default 14). */
  logDays?: number;
  /** The clock, for the log archive's date (default the real one). */
  now?: () => Date;
  /** Ends `logs`, which otherwise follows until the process is interrupted. */
  signal?: AbortSignal;
}

/** One tool of the health route (same shape as `ToolReport` in the server's preflight). */
interface ToolLine {
  tool: string;
  status: string;
  detail: string;
}

const POLL_MS = 200;

/** The link the human bookmarks: Chromium-based browsers send `*.localhost` to this machine. */
export function linkFor(port: number): string {
  return `http://forgequor.localhost:${port}`;
}

function pidFile(deps: LauncherDeps): string {
  return join(deps.recordsDir, "forgequor.pid");
}

function logFile(deps: LauncherDeps): string {
  return join(deps.recordsDir, "forgequor.log");
}

function archiveDir(deps: LauncherDeps): string {
  return join(deps.recordsDir, "logs");
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The PID the records name, if its process is still there; an outdated file is removed quietly. */
function livePid(deps: LauncherDeps): { pid: number; startedAt: number } | undefined {
  const file = pidFile(deps);
  if (!existsSync(file)) return undefined;
  const [first, second] = readFileSync(file, "utf8").trim().split("\n");
  const pid = Number(first);
  if (Number.isInteger(pid) && pid > 0 && isAlive(pid)) {
    // An older one-line file has no start time: its modification time stands in.
    const startedAt = Number(second) > 0 ? Number(second) : statSync(file).mtimeMs;
    return { pid, startedAt };
  }
  rmSync(file, { force: true });
  return undefined;
}

/** The tools the health route reports, or undefined when the port does not answer like Forgequor. */
async function readHealth(port: number): Promise<ToolLine[] | undefined> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { tools?: unknown };
    return Array.isArray(body.tools) ? (body.tools as ToolLine[]) : undefined;
  } catch {
    return undefined;
  }
}

/** Whether something accepts a TCP connection on the port. */
function portHeld(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: "127.0.0.1" });
    socket.setTimeout(2000, () => socket.destroy());
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
    socket.once("close", () => resolve(false));
  });
}

function logTail(deps: LauncherDeps): string[] {
  try {
    return readFileSync(logFile(deps), "utf8").split("\n").filter((l) => l !== "").slice(-20);
  } catch {
    return [];
  }
}

function showTools(deps: LauncherDeps, tools: ToolLine[]): void {
  for (const t of tools) deps.out(`${t.status === "ok" ? "\u2713" : "\u2717"} ${t.tool}: ${t.detail}`);
}

async function showBranch(deps: LauncherDeps): Promise<void> {
  const branch = await deps.readBranch();
  deps.out(`Branch: ${branch}`);
  if (branch !== "main") deps.out(`Warning: the checkout is on \`${branch}\`, not \`main\`: this may be unfinished work.`);
}

function formatUptime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `up ${d}d ${h}h`;
  if (h > 0) return `up ${h}h ${m}m`;
  if (m > 0) return `up ${m}m`;
  return `up ${s}s`;
}

/** SIGTERM to the group, SIGKILL after the grace; true when the kill was needed. */
async function stopGroup(pid: number, graceMs: number, sleep: (ms: number) => Promise<void>): Promise<boolean> {
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    /* the group is already gone */
  }
  const deadline = Date.now() + graceMs;
  while (isAlive(pid)) {
    if (Date.now() >= deadline) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        /* gone meanwhile */
      }
      while (isAlive(pid)) await sleep(POLL_MS);
      return true;
    }
    await sleep(POLL_MS);
  }
  return false;
}

async function start(deps: LauncherDeps, sleep: (ms: number) => Promise<void>): Promise<number> {
  const running = livePid(deps);
  if (running !== undefined) {
    if (await readHealth(deps.port)) {
      deps.out(`Forgequor is already running: ${linkFor(deps.port)}`);
      return 0;
    }
    deps.out(`Forgequor (pid ${running.pid}) is running but does not answer on port ${deps.port}. Run \`forgequor stop\` first.`);
    return 1;
  }
  if (await readHealth(deps.port)) {
    deps.out(
      `A Forgequor started outside \`forgequor start\` (for example \`npm start\` in a terminal) already answers on port ${deps.port}: ${linkFor(deps.port)}. Stop it where it runs, then start again.`,
    );
    return 1;
  }
  if (await portHeld(deps.port)) {
    deps.out(`Port ${deps.port} is taken by another program. Free it, or set FORGEQUOR_PORT in .env to use another port.`);
    return 1;
  }

  mkdirSync(deps.recordsDir, { recursive: true });
  archiveLog({ logFile: logFile(deps), archiveDir: archiveDir(deps), keepDays: deps.logDays ?? DEFAULT_LOG_DAYS, now: (deps.now ?? (() => new Date()))() });
  const log = openSync(logFile(deps), "a");
  const child = spawn(deps.server.command, deps.server.args, {
    cwd: deps.server.cwd,
    // The server archives the log itself every day: it is told where the log and the archives are.
    env: { ...(deps.server.env ?? process.env), FORGEQUOR_LOG_FILE: logFile(deps), FORGEQUOR_LOG_ARCHIVE_DIR: archiveDir(deps) },
    detached: true,
    stdio: ["ignore", log, log],
  });
  closeSync(log);
  let spawnError: Error | undefined;
  child.on("error", (e) => (spawnError = e));
  child.unref();
  const pid = child.pid;
  if (pid === undefined) {
    await sleep(0);
    deps.out(`Could not start Forgequor: ${spawnError?.message ?? "no process"}.`);
    return 1;
  }
  writeFileSync(pidFile(deps), `${pid}\n${Date.now()}\n`);
  deps.out("Starting Forgequor...");

  const fail = (why: string): number => {
    rmSync(pidFile(deps), { force: true });
    deps.out(why);
    deps.out(`Last lines of ${logFile(deps)}:`);
    for (const l of logTail(deps)) deps.out(`  ${l}`);
    return 1;
  };
  const deadline = Date.now() + (deps.startTimeoutMs ?? 120_000);
  while (Date.now() < deadline) {
    const tools = await readHealth(deps.port);
    if (tools) {
      deps.out(`Forgequor is running: ${linkFor(deps.port)}`);
      showTools(deps, tools);
      await showBranch(deps);
      return 0;
    }
    if (spawnError || !isAlive(pid)) return fail("Forgequor stopped while starting.");
    await sleep(POLL_MS);
  }
  await stopGroup(pid, deps.stopGraceMs ?? 15_000, sleep);
  return fail("Forgequor did not answer in time and was stopped.");
}

async function stop(deps: LauncherDeps, sleep: (ms: number) => Promise<void>): Promise<number> {
  const running = livePid(deps);
  if (running === undefined) {
    if (await readHealth(deps.port)) {
      deps.out(
        `A Forgequor not started by \`forgequor start\` answers on ${linkFor(deps.port)}. It is not stopped from here: stop it where it runs (for example Ctrl+C in its terminal).`,
      );
      return 1;
    }
    deps.out("Forgequor is not running.");
    return 0;
  }
  const forced = await stopGroup(running.pid, deps.stopGraceMs ?? 15_000, sleep);
  rmSync(pidFile(deps), { force: true });
  if (forced) {
    deps.out(`Forgequor (pid ${running.pid}) did not exit in time and was killed. Warning: Agents or Checks may have survived.`);
  } else {
    deps.out("Forgequor stopped. Runs that were running restart their Step at the next start.");
  }
  return 0;
}

async function status(deps: LauncherDeps): Promise<number> {
  const running = livePid(deps);
  const tools = await readHealth(deps.port);
  if (running !== undefined && tools) {
    deps.out(`Forgequor is running: ${linkFor(deps.port)}`);
    deps.out(`pid ${running.pid}, ${formatUptime(Date.now() - running.startedAt)}`);
    showTools(deps, tools);
    await showBranch(deps);
    return 0;
  }
  if (running === undefined && tools) {
    deps.out(
      `A Forgequor not started by \`forgequor start\` answers on ${linkFor(deps.port)}. Stop it where it runs (for example Ctrl+C in its terminal).`,
    );
    return 1;
  }
  deps.out("Forgequor is not running.");
  return 1;
}

async function restart(deps: LauncherDeps, sleep: (ms: number) => Promise<void>): Promise<number> {
  const stopped = await stop(deps, sleep);
  if (stopped !== 0) return stopped;
  return start(deps, sleep);
}

/** Prints the log, then each line appended to it, until the signal aborts. A shrinking file restarts from its top. */
async function logs(deps: LauncherDeps, sleep: (ms: number) => Promise<void>): Promise<number> {
  const file = logFile(deps);
  if (!existsSync(file)) {
    deps.out(`No log yet: ${file} appears once Forgequor has been started with \`forgequor start\`.`);
    return 0;
  }
  let position = 0;
  let partial = "";
  const fd = openSync(file, "r");
  try {
    while (!deps.signal?.aborted) {
      const size = statSync(file).size;
      if (size < position) {
        position = 0;
        partial = "";
      }
      if (size > position) {
        const buffer = Buffer.alloc(size - position);
        const read = readSync(fd, buffer, 0, buffer.length, position);
        position += read;
        const parts = (partial + buffer.toString("utf8", 0, read)).split("\n");
        partial = parts.pop() ?? "";
        for (const line of parts) deps.out(line);
      } else {
        await sleep(POLL_MS);
      }
    }
  } finally {
    closeSync(fd);
  }
  return 0;
}

async function open(deps: LauncherDeps): Promise<number> {
  const running = livePid(deps) !== undefined || (await readHealth(deps.port)) !== undefined;
  if (!running) deps.out("Warning: Forgequor is not running. `forgequor start` starts it.");
  await deps.openUrl(linkFor(deps.port));
  return 0;
}

const SUBCOMMANDS: Array<[string, string]> = [
  ["start", "start Forgequor in the background and print its link"],
  ["stop", "stop Forgequor and its Agents"],
  ["restart", "stop then start Forgequor"],
  ["status", "say whether Forgequor is running (pid, uptime, link, branch, tools)"],
  ["logs", "follow the log live until Ctrl+C"],
  ["open", "open the UI in the browser"],
  ["help", "list these subcommands"],
];

function showHelp(deps: LauncherDeps): void {
  deps.out("Usage: forgequor <subcommand>");
  for (const [name, text] of SUBCOMMANDS) deps.out(`  ${name.padEnd(8)}${text}`);
}

/** Runs one `forgequor` subcommand; returns the exit code. */
export async function runLauncher(args: string[], deps: LauncherDeps): Promise<number> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  switch (args[0]) {
    case "start":
      return start(deps, sleep);
    case "stop":
      return stop(deps, sleep);
    case "restart":
      return restart(deps, sleep);
    case "status":
      return status(deps);
    case "logs":
      return logs(deps, sleep);
    case "open":
      return open(deps);
    case undefined:
    case "help":
      showHelp(deps);
      return 0;
    default:
      deps.out(`Unknown subcommand: ${args[0]}`);
      showHelp(deps);
      return 1;
  }
}
