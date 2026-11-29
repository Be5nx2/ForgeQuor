import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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
  /** How long `stop` waits for the process to exit (default 30 seconds). */
  stopTimeoutMs?: number;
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

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The PID the records name, if its process is still there; an outdated file is removed quietly. */
function livePid(deps: LauncherDeps): number | undefined {
  const file = pidFile(deps);
  if (!existsSync(file)) return undefined;
  const pid = Number(readFileSync(file, "utf8").trim());
  if (Number.isInteger(pid) && pid > 0 && isAlive(pid)) return pid;
  rmSync(file, { force: true });
  return undefined;
}

/** Whether something on the port answers the health route like Forgequor. */
async function answersHealth(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return false;
    const body = (await res.json()) as { tools?: unknown };
    return Array.isArray(body.tools);
  } catch {
    return false;
  }
}

async function start(deps: LauncherDeps, sleep: (ms: number) => Promise<void>): Promise<number> {
  const running = livePid(deps);
  if (running !== undefined) {
    if (await answersHealth(deps.port)) {
      deps.out(`Forgequor is already running: ${linkFor(deps.port)}`);
      return 0;
    }
    deps.out(`Forgequor (pid ${running}) is running but does not answer on port ${deps.port}. Run \`forgequor stop\` first.`);
    return 1;
  }

  mkdirSync(deps.recordsDir, { recursive: true });
  const log = openSync(logFile(deps), "a");
  const child = spawn(deps.server.command, deps.server.args, {
    cwd: deps.server.cwd,
    env: deps.server.env ?? process.env,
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
  writeFileSync(pidFile(deps), `${pid}\n`);
  deps.out("Starting Forgequor...");

  const deadline = Date.now() + (deps.startTimeoutMs ?? 120_000);
  while (Date.now() < deadline) {
    if (await answersHealth(deps.port)) {
      deps.out(`Forgequor is running: ${linkFor(deps.port)}`);
      return 0;
    }
    if (spawnError || !isAlive(pid)) {
      rmSync(pidFile(deps), { force: true });
      deps.out(`Forgequor stopped while starting. See ${logFile(deps)}.`);
      return 1;
    }
    await sleep(POLL_MS);
  }
  deps.out(`Forgequor did not answer in time. See ${logFile(deps)}.`);
  return 1;
}

async function stop(deps: LauncherDeps, sleep: (ms: number) => Promise<void>): Promise<number> {
  const pid = livePid(deps);
  if (pid === undefined) {
    deps.out("Forgequor is not running.");
    return 0;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    /* the group is already gone */
  }
  const deadline = Date.now() + (deps.stopTimeoutMs ?? 30_000);
  while (isAlive(pid)) {
    if (Date.now() >= deadline) {
      deps.out(`Forgequor (pid ${pid}) did not stop in time.`);
      return 1;
    }
    await sleep(POLL_MS);
  }
  rmSync(pidFile(deps), { force: true });
  deps.out("Forgequor stopped. Runs that were running restart their Step at the next start.");
  return 0;
}

async function status(deps: LauncherDeps): Promise<number> {
  if (livePid(deps) !== undefined && (await answersHealth(deps.port))) {
    deps.out(`Forgequor is running: ${linkFor(deps.port)}`);
    return 0;
  }
  deps.out("Forgequor is not running.");
  return 1;
}

/** Runs one `forgequor` subcommand; returns the exit code. */
export async function runLauncher(args: string[], deps: LauncherDeps): Promise<number> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  switch (args[0]) {
    case "start":
      return start(deps, sleep);
    case "stop":
      return stop(deps, sleep);
    case "status":
      return status(deps);
    default:
      deps.out("Usage: forgequor start | stop | status");
      return 1;
  }
}
