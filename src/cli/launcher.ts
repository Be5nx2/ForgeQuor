import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { archiveLog, DEFAULT_LOG_DAYS } from "../startup/log-archive.js";
import type { ToolReport } from "../startup/preflight.js";

/** What the launcher needs from the outside, so tests can run it against a fake server in a temporary folder. */
export interface LauncherDeps {
  /** The command that runs the server in the foreground (the same entry point as `npm start`). */
  server: {
    command: string;
    args: string[];
    cwd: string;
    env?: NodeJS.ProcessEnv;
    /** The server's entry script, which its command line must contain to count as ours (default: the last of `args`). */
    entry?: string;
  };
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
  /** The command line of a process, or undefined when it is gone (default `ps -o command= -p <pid>`). */
  readCommand?: (pid: number) => string | undefined;
  /** Ends `logs`, which otherwise follows until the process is interrupted. */
  signal?: AbortSignal;
}

const POLL_MS = 200;

/** The optional settings of `LauncherDeps`, with their defaults applied once. */
interface Settings {
  sleep: (ms: number) => Promise<void>;
  stopGraceMs: number;
  startTimeoutMs: number;
  logDays: number;
  now: () => Date;
}

function settingsOf(deps: LauncherDeps): Settings {
  return {
    sleep: deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))),
    stopGraceMs: deps.stopGraceMs ?? 15_000,
    startTimeoutMs: deps.startTimeoutMs ?? 120_000,
    logDays: deps.logDays ?? DEFAULT_LOG_DAYS,
    now: deps.now ?? (() => new Date()),
  };
}

function psCommand(pid: number): string | undefined {
  try {
    return execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).trim() || undefined;
  } catch {
    return undefined;
  }
}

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

/** Whether the process exists. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Whether any process of the group led by `pid` exists (the `tsx` wrapper's `node` child may outlive it). */
function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Whether the process is our server: it exists and its command line holds the server's entry script (PIDs get recycled). */
function isOurServer(deps: LauncherDeps, pid: number): boolean {
  if (!isAlive(pid)) return false;
  const entry = deps.server.entry ?? deps.server.args[deps.server.args.length - 1];
  if (entry === undefined) return false;
  return (deps.readCommand ?? psCommand)(pid)?.includes(entry) ?? false;
}

/** The server the records name, if it is still there; an outdated file (also a recycled PID) is removed quietly. */
function runningRecord(deps: LauncherDeps): { pid: number; startedAt: number } | undefined {
  const file = pidFile(deps);
  if (!existsSync(file)) return undefined;
  const [first, second] = readFileSync(file, "utf8").trim().split("\n");
  const pid = Number(first);
  if (Number.isInteger(pid) && pid > 0 && isOurServer(deps, pid)) {
    // An older one-line file has no start time: its modification time stands in.
    const startedAt = Number(second) > 0 ? Number(second) : statSync(file).mtimeMs;
    return { pid, startedAt };
  }
  rmSync(file, { force: true });
  return undefined;
}

/** The tools the health route reports, or undefined when the port does not answer like Forgequor. */
async function readTools(port: number): Promise<ToolReport[] | undefined> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { tools?: unknown };
    return Array.isArray(body.tools) ? (body.tools as ToolReport[]) : undefined;
  } catch {
    return undefined;
  }
}

/** What to say when something answers on the port that `forgequor start` did not start. */
function foreignMessage(deps: LauncherDeps, then: string): string {
  return `A Forgequor not started by \`forgequor start\` (for example \`npm start\` in a terminal) answers on ${linkFor(deps.port)}. ${then}`;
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

function showTools(deps: LauncherDeps, tools: ToolReport[]): void {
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
async function stopGroup(pid: number, { stopGraceMs: graceMs, sleep }: Settings): Promise<boolean> {
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    /* the group is already gone */
  }
  const deadline = Date.now() + graceMs;
  while (groupAlive(pid)) {
    if (Date.now() >= deadline) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        /* gone meanwhile */
      }
      while (groupAlive(pid)) await sleep(POLL_MS);
      return true;
    }
    await sleep(POLL_MS);
  }
  return false;
}

async function start(deps: LauncherDeps, cfg: Settings): Promise<number> {
  const { sleep } = cfg;
  const record = runningRecord(deps);
  if (record !== undefined) {
    if (await readTools(deps.port)) {
      deps.out(`Forgequor is already running: ${linkFor(deps.port)}`);
      return 0;
    }
    deps.out(`Forgequor (pid ${record.pid}) is running but does not answer on port ${deps.port}. Run \`forgequor stop\` first.`);
    return 1;
  }
  if (await readTools(deps.port)) {
    deps.out(foreignMessage(deps, "Stop it where it runs, then start again."));
    return 1;
  }
  if (await portHeld(deps.port)) {
    deps.out(`Port ${deps.port} is taken by another program. Free it, or set FORGEQUOR_PORT in .env to use another port.`);
    return 1;
  }

  mkdirSync(deps.recordsDir, { recursive: true });
  try {
    archiveLog({ logFile: logFile(deps), archiveDir: archiveDir(deps), keepDays: cfg.logDays, now: cfg.now() });
  } catch (e) {
    deps.out(`Warning: could not archive the log (${(e as Error).message}); starting anyway.`);
  }
  const log = openSync(logFile(deps), "a");
  const child = spawn(deps.server.command, deps.server.args, {
    cwd: deps.server.cwd,
    // The server archives the log itself at each midnight: it is told where the log is (the archives are next to it).
    env: { ...(deps.server.env ?? process.env), FORGEQUOR_LOG_FILE: logFile(deps) },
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
  const deadline = Date.now() + cfg.startTimeoutMs;
  while (Date.now() < deadline) {
    const tools = await readTools(deps.port);
    if (tools) {
      deps.out(`Forgequor is running: ${linkFor(deps.port)}`);
      showTools(deps, tools);
      await showBranch(deps);
      return 0;
    }
    if (spawnError || !groupAlive(pid)) return fail("Forgequor stopped while starting.");
    await sleep(POLL_MS);
  }
  await stopGroup(pid, cfg);
  return fail("Forgequor did not answer in time and was stopped.");
}

async function stop(deps: LauncherDeps, cfg: Settings): Promise<number> {
  const record = runningRecord(deps);
  if (record === undefined) {
    if (await readTools(deps.port)) {
      deps.out(foreignMessage(deps, "It is not stopped from here: stop it where it runs (for example Ctrl+C in its terminal)."));
      return 1;
    }
    deps.out("Forgequor is not running.");
    return 0;
  }
  const forced = await stopGroup(record.pid, cfg);
  rmSync(pidFile(deps), { force: true });
  if (forced) {
    deps.out(`Forgequor (pid ${record.pid}) did not exit in time and was killed. Warning: Agents or Checks may have survived.`);
  } else {
    deps.out("Forgequor stopped. Runs that were running restart their Step at the next start.");
  }
  return 0;
}

async function status(deps: LauncherDeps): Promise<number> {
  const record = runningRecord(deps);
  const tools = await readTools(deps.port);
  if (record !== undefined && tools) {
    deps.out(`Forgequor is running: ${linkFor(deps.port)}`);
    deps.out(`pid ${record.pid}, ${formatUptime(Date.now() - record.startedAt)}`);
    showTools(deps, tools);
    await showBranch(deps);
    return 0;
  }
  if (record === undefined && tools) {
    deps.out(foreignMessage(deps, "Stop it where it runs (for example Ctrl+C in its terminal)."));
    return 1;
  }
  deps.out("Forgequor is not running.");
  return 1;
}

async function restart(deps: LauncherDeps, cfg: Settings): Promise<number> {
  const stopped = await stop(deps, cfg);
  if (stopped !== 0) return stopped;
  return start(deps, cfg);
}

/** Prints the log, then each line appended to it, until the signal aborts. A shrinking file restarts from its top. */
async function logs(deps: LauncherDeps, { sleep }: Settings): Promise<number> {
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
  const isRunning = runningRecord(deps) !== undefined || (await readTools(deps.port)) !== undefined;
  if (!isRunning) deps.out("Warning: Forgequor is not running. `forgequor start` starts it.");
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
  const cfg = settingsOf(deps);
  switch (args[0]) {
    case "start":
      return start(deps, cfg);
    case "stop":
      return stop(deps, cfg);
    case "restart":
      return restart(deps, cfg);
    case "status":
      return status(deps);
    case "logs":
      return logs(deps, cfg);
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
