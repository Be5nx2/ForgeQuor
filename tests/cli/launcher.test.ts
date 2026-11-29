import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const outsiders: ChildProcess[] = [];

/** A server started outside the launcher (like `npm start` in a terminal). */
async function outsider(mode: string): Promise<void> {
  const child = spawn(process.execPath, [fakeServer, String(port), mode], { stdio: "ignore" });
  outsiders.push(child);
  await new Promise((r) => setTimeout(r, 600));
}

const run = (...args: string[]) => runLauncher(args, deps);
const said = () => lines.join("\n");
const pidPath = () => join(records, "forgequor.pid");

beforeEach(async () => {
  records = mkdtempSync(join(tmpdir(), "forgequor-cli-"));
  port = await freePort();
  lines = [];
  deps = {
    server: { command: process.execPath, args: [fakeServer, String(port)], cwd: records },
    recordsDir: records,
    port,
    out: (l) => lines.push(l),
    startTimeoutMs: 10_000,
    stopGraceMs: 600,
    readBranch: () => branch,
  };
  branch = "main";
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
    expect(said()).toContain("started outside `forgequor start`");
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
    deps.server = { command: process.execPath, args: [fakeServer, String(port), "exit"], cwd: records };
    expect(await run("start")).toBe(1);
    expect(said()).toContain("logline-25");
    expect(said()).toContain("logline-06");
    expect(said()).not.toContain("logline-05");
    expect(existsSync(pidPath())).toBe(false);
  });

  it("stops a server that never answers, shows the log, exits 1", async () => {
    deps.server = { command: process.execPath, args: [fakeServer, String(port), "silent"], cwd: records };
    deps.startTimeoutMs = 800;
    expect(await run("start")).toBe(1);
    expect(said()).toContain("did not answer in time");
    expect(said()).toContain("fake server silent");
    expect(existsSync(pidPath())).toBe(false);
  });

  it("kills a server that ignores SIGTERM and warns", async () => {
    deps.server = { command: process.execPath, args: [fakeServer, String(port), "ignoreterm"], cwd: records };
    await run("start");
    const pid = Number(readFileSync(pidPath(), "utf8").split("\n")[0]);
    lines.length = 0;
    expect(await run("stop")).toBe(0);
    expect(said()).toContain("Agents or Checks may have survived");
    expect(existsSync(pidPath())).toBe(false);
    expect(() => process.kill(pid, 0)).toThrow();
  });
});
