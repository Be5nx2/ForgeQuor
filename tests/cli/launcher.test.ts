import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, mkdtempSync, existsSync, readFileSync, rmSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runLauncher, type LauncherDeps } from "../../src/cli/launcher.js";

const fakeServer = fileURLToPath(new URL("./fake-server.mjs", import.meta.url));

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

let records: string;
let port: number;
let lines: string[];
let deps: LauncherDeps;
let branch = "main";
let opened: string[];
const outsiders: ChildProcess[] = [];

/** A server started outside the launcher (like `npm start` in a terminal). */
async function outsider(mode: string): Promise<void> {
  const child = spawn(process.execPath, [fakeServer, String(port), mode], { stdio: "ignore" });
  outsiders.push(child);
  await new Promise((r) => setTimeout(r, 600));
}

/** The fake server as the launcher's server, in a mode; `entry` is the script the PID check looks for in the command line. */
const fake = (mode?: string): LauncherDeps["server"] => ({
  command: process.execPath,
  args: [fakeServer, String(port), ...(mode ? [mode] : [])],
  entry: fakeServer,
  cwd: records,
});

const pidOf = () => Number(readFileSync(pidPath(), "utf8").split("\n")[0]);
const run = (...args: string[]) => runLauncher(args, deps);
const said = () => lines.join("\n");
const pidPath = () => join(records, "forgequor.pid");

beforeEach(async () => {
  records = mkdtempSync(join(tmpdir(), "forgequor-cli-"));
  port = await freePort();
  lines = [];
  deps = {
    server: fake(),
    recordsDir: records,
    port,
    out: (l) => lines.push(l),
    startTimeoutMs: 10_000,
    stopGraceMs: 600,
    readBranch: () => branch,
    openUrl: (url) => {
      opened.push(url);
    },
  };
  branch = "main";
  opened = [];
});

afterEach(() => {
  for (const c of outsiders.splice(0)) c.kill("SIGKILL");
  if (existsSync(pidPath())) {
    const pid = Number(readFileSync(pidPath(), "utf8").split("\n")[0]);
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
  rmSync(records, { recursive: true, force: true });
});

describe("log archiving at start", () => {
  it("archives the previous log to the day's file, empties it, and tells the server where the log is", async () => {
    writeFileSync(join(records, "forgequor.log"), "old line 1\nold line 2\n");
    utimesSync(join(records, "forgequor.log"), new Date(2026, 10, 29, 8, 0, 0), new Date(2026, 10, 29, 8, 0, 0));
    const day = new Date(2026, 10, 29, 9, 0, 0);
    deps.now = () => day;
    expect(await run("start")).toBe(0);
    expect(readFileSync(join(records, "logs", "forgequor-2026-11-29.log"), "utf8")).toBe("old line 1\nold line 2\n");
    const log = readFileSync(join(records, "forgequor.log"), "utf8");
    expect(log).not.toContain("old line");
    expect(log).toContain(`log file env: ${join(records, "forgequor.log")}`);
    expect(log).toContain("archive dir env: undefined");
  });

  it("names the archive after the day the lines were written, not the day of the start", async () => {
    const log = join(records, "forgequor.log");
    writeFileSync(log, "yesterday\n");
    utimesSync(log, new Date(2026, 10, 28, 23, 50, 0), new Date(2026, 10, 28, 23, 50, 0));
    deps.now = () => new Date(2026, 10, 29, 9, 0, 0);
    expect(await run("start")).toBe(0);
    expect(readFileSync(join(records, "logs", "forgequor-2026-11-28.log"), "utf8")).toBe("yesterday\n");
  });

  it("warns and starts anyway when archiving fails", async () => {
    writeFileSync(join(records, "forgequor.log"), "old\n");
    writeFileSync(join(records, "logs"), "not a folder");
    expect(await run("start")).toBe(0);
    expect(said()).toMatch(/Warning: could not archive the log/);
    expect(said()).toContain("Forgequor is running");
  });

  it("does not archive when Forgequor is already running", async () => {
    expect(await run("start")).toBe(0);
    writeFileSync(join(records, "forgequor.log"), "kept\n", { flag: "a" });
    expect(await run("start")).toBe(0);
    expect(readFileSync(join(records, "forgequor.log"), "utf8")).toContain("kept");
    expect(existsSync(join(records, "logs"))).toBe(false);
  });
});

describe("forgequor start, status, stop", () => {
  it("starts in the background, reports it, and stops it", async () => {
    expect(await run("status")).toBe(1);
    expect(said()).toContain("not running");

    expect(await run("start")).toBe(0);
    expect(said()).toContain(`http://forgequor.localhost:${port}`);
    expect(existsSync(pidPath())).toBe(true);
    expect(readFileSync(join(records, "forgequor.log"), "utf8")).toContain("fake server");

    lines.length = 0;
    expect(await run("status")).toBe(0);
    expect(said()).toContain("running");
    expect(said()).toContain(`http://forgequor.localhost:${port}`);

    const pid = Number(readFileSync(pidPath(), "utf8").split("\n")[0]);
    lines.length = 0;
    expect(await run("stop")).toBe(0);
    expect(said()).toContain("restart their Step");
    expect(existsSync(pidPath())).toBe(false);
    expect(() => process.kill(pid, 0)).toThrow();
    expect(await run("status")).toBe(1);
  });

  it("says it is already running when started twice", async () => {
    expect(await run("start")).toBe(0);
    const pid = readFileSync(pidPath(), "utf8");
    lines.length = 0;
    expect(await run("start")).toBe(0);
    expect(said()).toContain("already running");
    expect(said()).toContain(`http://forgequor.localhost:${port}`);
    expect(readFileSync(pidPath(), "utf8")).toBe(pid);
  });

  it("stop when not running says so and succeeds, twice", async () => {
    expect(await run("stop")).toBe(0);
    expect(said()).toContain("not running");
    await run("start");
    expect(await run("stop")).toBe(0);
    lines.length = 0;
    expect(await run("stop")).toBe(0);
    expect(said()).toContain("not running");
  });

  it("removes an outdated PID file quietly and starts", async () => {
    writeFileSync(pidPath(), "999999\n");
    expect(await run("status")).toBe(1);
    expect(existsSync(pidPath())).toBe(false);
    writeFileSync(pidPath(), "999999\n");
    expect(await run("start")).toBe(0);
    expect(said()).not.toContain("already running");
    expect(Number(readFileSync(pidPath(), "utf8").split("\n")[0])).not.toBe(999999);
  });

  it("never stops a live process that is not the server (recycled PID)", async () => {
    writeFileSync(pidPath(), `${process.pid}\n${Date.now()}\n`);
    expect(await run("stop")).toBe(0);
    expect(said()).toContain("not running");
    expect(existsSync(pidPath())).toBe(false);
    expect(() => process.kill(process.pid, 0)).not.toThrow();

    writeFileSync(pidPath(), `${process.pid}\n${Date.now()}\n`);
    expect(await run("status")).toBe(1);
    expect(existsSync(pidPath())).toBe(false);

    writeFileSync(pidPath(), `${process.pid}\n${Date.now()}\n`);
    expect(await run("start")).toBe(0);
    expect(said()).not.toContain("already running");
    expect(pidOf()).not.toBe(process.pid);
  });

  it("stop waits until the whole process group is gone", async () => {
    deps.server = fake("lingering");
    await run("start");
    const pid = pidOf();
    expect(await run("stop")).toBe(0);
    expect(() => process.kill(-pid, 0)).toThrow();
  });

  it("fails when the server dies while starting", async () => {
    deps.server = { command: process.execPath, args: ["-e", "process.exit(3)"], cwd: records };
    expect(await run("start")).toBe(1);
    expect(existsSync(pidPath())).toBe(false);
  });

  it("prints the tools and the branch, and warns off main", async () => {
    expect(await run("start")).toBe(0);
    expect(said()).toContain("\u2713 claude: Claude Code authenticated.");
    expect(said()).toContain("\u2717 gh: Run `gh auth login`.");
    expect(said()).toContain("Branch: main");
    expect(said()).not.toContain("Warning");
    await run("stop");

    branch = "feat/cli";
    lines.length = 0;
    expect(await run("start")).toBe(0);
    expect(said()).toContain("Branch: feat/cli");
    expect(said()).toContain("not `main`");
  });

  it("status shows pid, uptime, link, tools and branch, also from an old one-line PID file", async () => {
    await run("start");
    const pid = Number(readFileSync(pidPath(), "utf8").split("\n")[0]);
    lines.length = 0;
    expect(await run("status")).toBe(0);
    expect(said()).toContain(`pid ${pid}`);
    expect(said()).toMatch(/up \d+s/);
    expect(said()).toContain("\u2717 gh:");
    expect(said()).toContain("Branch: main");

    writeFileSync(pidPath(), `${pid}\n`);
    lines.length = 0;
    expect(await run("status")).toBe(0);
    expect(said()).toMatch(/pid \d+, up /);
  });

  it("refuses to touch a Forgequor it did not start", async () => {
    await outsider("normal");
    expect(await run("start")).toBe(1);
    expect(said()).toContain("not started by `forgequor start`");
    expect(existsSync(pidPath())).toBe(false);

    lines.length = 0;
    expect(await run("stop")).toBe(1);
    expect(said()).toContain(`http://forgequor.localhost:${port}`);
    expect(said()).toContain("where it runs");
    expect(outsiders[0]?.exitCode).toBeNull();

    lines.length = 0;
    expect(await run("status")).toBe(1);
    expect(said()).toContain("not started by");
  });

  it.each(["other", "tcp"])("refuses when something else (%s) holds the port", async (mode) => {
    await outsider(mode);
    expect(await run("start")).toBe(1);
    expect(said()).toContain("another program");
    expect(said()).toContain("FORGEQUOR_PORT");
    expect(existsSync(pidPath())).toBe(false);
    lines.length = 0;
    expect(await run("status")).toBe(1);
    expect(said()).toContain("not running");
  });

  it("shows the last 20 log lines when the server exits during start", async () => {
    deps.server = fake("exit");
    expect(await run("start")).toBe(1);
    expect(said()).toContain("logline-25");
    expect(said()).toContain("logline-06");
    expect(said()).not.toContain("logline-05");
    expect(existsSync(pidPath())).toBe(false);
  });

  it("stops a server that never answers, shows the log, exits 1", async () => {
    deps.server = fake("silent");
    deps.startTimeoutMs = 800;
    expect(await run("start")).toBe(1);
    expect(said()).toContain("did not answer in time");
    expect(said()).toContain("fake server silent");
    expect(existsSync(pidPath())).toBe(false);
  });

  it("kills a server that ignores SIGTERM and warns", async () => {
    deps.server = fake("ignoreterm");
    await run("start");
    const pid = Number(readFileSync(pidPath(), "utf8").split("\n")[0]);
    lines.length = 0;
    expect(await run("stop")).toBe(0);
    expect(said()).toContain("Agents or Checks may have survived");
    expect(existsSync(pidPath())).toBe(false);
    expect(() => process.kill(pid, 0)).toThrow();
  });
});

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 50));
  expect(cond()).toBe(true);
};
describe("forgequor restart", () => {
  it("restarts a running Forgequor under a new pid", async () => {
    await run("start");
    const before = pidOf();
    lines.length = 0;
    expect(await run("restart")).toBe(0);
    expect(said()).toContain("Forgequor stopped");
    expect(said()).toContain("Forgequor is running");
    expect(pidOf()).not.toBe(before);
    expect(() => process.kill(before, 0)).toThrow();
    expect(await run("status")).toBe(0);
  });

  it("just starts when nothing was running", async () => {
    expect(await run("restart")).toBe(0);
    expect(await run("status")).toBe(0);
  });

  it("refuses for a Forgequor it did not start", async () => {
    await outsider("normal");
    expect(await run("restart")).toBe(1);
    expect(said()).toContain("not started by");
    expect(outsiders[0]?.exitCode).toBeNull();
  });
});

describe("forgequor logs", () => {
  it("says so when there is no log yet", async () => {
    expect(await run("logs")).toBe(0);
    expect(said()).toContain("No log yet");
  });

  it("follows the log, also after it is emptied and refilled, until aborted", async () => {
    const log = join(records, "forgequor.log");
    writeFileSync(log, "first\nsecond\n");
    const abort = new AbortController();
    deps.signal = abort.signal;
    const done = run("logs");
    await until(() => lines.includes("second"));
    expect(lines).toEqual(["first", "second"]);

    appendFileSync(log, "third\n");
    await until(() => lines.includes("third"));

    truncateSync(log, 0);
    await new Promise((r) => setTimeout(r, 400));
    appendFileSync(log, "fresh\n");
    await until(() => lines.includes("fresh"));
    expect(lines).toEqual(["first", "second", "third", "fresh"]);

    abort.abort();
    expect(await done).toBe(0);
  });
});

describe("forgequor open", () => {
  it("opens the link without a warning when running", async () => {
    await run("start");
    lines.length = 0;
    expect(await run("open")).toBe(0);
    expect(opened).toEqual([`http://forgequor.localhost:${port}`]);
    expect(said()).not.toContain("not running");
  });

  it("warns when not running, then opens anyway", async () => {
    expect(await run("open")).toBe(0);
    expect(said()).toContain("not running");
    expect(said()).toContain("forgequor start");
    expect(opened).toEqual([`http://forgequor.localhost:${port}`]);
  });
});

describe("forgequor help", () => {
  const names = ["start", "stop", "restart", "status", "logs", "open", "help"];

  it.each([[[]], [["help"]]])("lists every subcommand for %j", async (args) => {
    expect(await run(...args)).toBe(0);
    for (const n of names) expect(said()).toMatch(new RegExp(`^\\s+${n}\\s+\\S`, "m"));
  });

  it("names an unknown subcommand, lists the others, exits 1", async () => {
    expect(await run("frobnicate")).toBe(1);
    expect(said()).toContain("Unknown subcommand: frobnicate");
    for (const n of names) expect(said()).toContain(n);
  });
});
