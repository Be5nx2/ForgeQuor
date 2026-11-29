import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkTools, type ToolReport } from "../../src/startup/preflight.js";

let binDir: string;
let origPath: string;

function writeFake(name: string, { exitCode = 0, stdout = "" }: { exitCode?: number; stdout?: string } = {}): void {
  const script = join(binDir, name);
  const escaped = stdout.replace(/'/g, "'\\''");
  writeFileSync(script, `#!/bin/sh\nprintf '%s' '${escaped}'\nexit ${exitCode}\n`);
  chmodSync(script, 0o755);
}

function writeAll(): void {
  writeFake("git", { stdout: "git version 2.0.0\n" });
  writeFake("gh");
  writeFake("claude", { stdout: JSON.stringify({ loggedIn: true }) });
  writeFake("codex");
}

beforeEach(() => {
  origPath = process.env.PATH!;
  binDir = mkdtempSync(join(tmpdir(), "forgequor-preflight-"));
  process.env.PATH = binDir;
  writeAll();
});

afterEach(() => {
  process.env.PATH = origPath;
  rmSync(binDir, { recursive: true, force: true });
});

function pick(reports: ToolReport[], tool: ToolReport["tool"]): ToolReport {
  return reports.find((r) => r.tool === tool)!;
}

describe("checkTools", () => {
  describe("git", () => {
    it("ok when git is installed", async () => {
      const reports = await checkTools();
      expect(pick(reports, "git")).toMatchObject({ status: "ok", detail: "git version 2.0.0" });
    });

    it("missing when git binary is not found", async () => {
      rmSync(join(binDir, "git"));
      const reports = await checkTools();
      expect(pick(reports, "git")).toMatchObject({ status: "missing" });
    });
  });

  describe("gh", () => {
    it("ok when gh is authenticated", async () => {
      const reports = await checkTools();
      expect(pick(reports, "gh")).toMatchObject({ status: "ok" });
    });

    it("missing when gh binary is not found", async () => {
      rmSync(join(binDir, "gh"));
      const reports = await checkTools();
      expect(pick(reports, "gh")).toMatchObject({ status: "missing" });
    });

    it("unauthenticated when gh exits non-zero", async () => {
      writeFake("gh", { exitCode: 1 });
      const reports = await checkTools();
      expect(pick(reports, "gh")).toMatchObject({ status: "unauthenticated" });
    });
  });

  describe("claude", () => {
    it("ok when loggedIn is true in the JSON output", async () => {
      const reports = await checkTools();
      expect(pick(reports, "claude")).toMatchObject({ status: "ok" });
    });

    it("missing when claude binary is not found", async () => {
      rmSync(join(binDir, "claude"));
      const reports = await checkTools();
      expect(pick(reports, "claude")).toMatchObject({ status: "missing" });
    });

    it("unauthenticated when claude exits non-zero", async () => {
      writeFake("claude", { exitCode: 1 });
      const reports = await checkTools();
      expect(pick(reports, "claude")).toMatchObject({ status: "unauthenticated" });
    });

    it("unauthenticated when loggedIn is false in the JSON output", async () => {
      writeFake("claude", { stdout: JSON.stringify({ loggedIn: false }) });
      const reports = await checkTools();
      expect(pick(reports, "claude")).toMatchObject({ status: "unauthenticated" });
    });

    it("ok when the output is not JSON (unknown format does not block)", async () => {
      writeFake("claude", { stdout: "Claude Code v1.0 running" });
      const reports = await checkTools();
      expect(pick(reports, "claude")).toMatchObject({ status: "ok" });
    });
  });

  describe("codex", () => {
    it("ok when codex is authenticated", async () => {
      const reports = await checkTools();
      expect(pick(reports, "codex")).toMatchObject({ status: "ok" });
    });

    it("missing when codex binary is not found", async () => {
      rmSync(join(binDir, "codex"));
      const reports = await checkTools();
      expect(pick(reports, "codex")).toMatchObject({ status: "missing" });
    });

    it("unauthenticated when codex exits non-zero", async () => {
      writeFake("codex", { exitCode: 1 });
      const reports = await checkTools();
      expect(pick(reports, "codex")).toMatchObject({ status: "unauthenticated" });
    });
  });
});
