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
  };
});

afterEach(() => {
  if (existsSync(pidPath())) {
    const pid = Number(readFileSync(pidPath(), "utf8"));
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

    const pid = Number(readFileSync(pidPath(), "utf8"));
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
    expect(Number(readFileSync(pidPath(), "utf8"))).not.toBe(999999);
  });

  it("fails when the server dies while starting", async () => {
    deps.server = { command: process.execPath, args: ["-e", "process.exit(3)"], cwd: records };
    expect(await run("start")).toBe(1);
    expect(existsSync(pidPath())).toBe(false);
  });
});
