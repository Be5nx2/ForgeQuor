import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { archiveLog, msUntilNextMidnight, parseLogDays } from "../../src/startup/log-archive.js";

let dir: string;
let logFile: string;
let archiveDir: string;
const now = new Date(2026, 10, 29, 10, 0, 0);
const archive = (keepDays = 14, at = now) => archiveLog({ logFile, archiveDir, keepDays, now: at });

/** Writes the log as if its last line was written at `at`. */
function writeLog(text: string, at: Date = now): void {
  writeFileSync(logFile, text);
  utimesSync(logFile, at, at);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "forgequor-logarchive-"));
  logFile = join(dir, "forgequor.log");
  archiveDir = join(dir, "logs");
});

describe("archiveLog", () => {
  it("copies the log to the day's file and empties it", () => {
    writeLog("line 1\nline 2\n");
    archive();
    expect(readFileSync(join(archiveDir, "forgequor-2026-11-29.log"), "utf8")).toBe("line 1\nline 2\n");
    expect(readFileSync(logFile, "utf8")).toBe("");
  });

  it("appends when the day is archived twice", () => {
    writeLog("first\n");
    archive();
    writeLog("second\n", new Date(2026, 10, 29, 22, 0, 0));
    archive(14, new Date(2026, 10, 29, 23, 0, 0));
    expect(readdirSync(archiveDir)).toEqual(["forgequor-2026-11-29.log"]);
    expect(readFileSync(join(archiveDir, "forgequor-2026-11-29.log"), "utf8")).toBe("first\nsecond\n");
  });

  it("dates the archive by the log's last write, not by now", () => {
    writeLog("late\n", new Date(2026, 10, 28, 23, 59, 0));
    archive(14, new Date(2026, 10, 29, 0, 0, 5));
    expect(readdirSync(archiveDir)).toEqual(["forgequor-2026-11-28.log"]);
  });

  it("creates no archive for an empty or missing log", () => {
    archive();
    expect(existsSync(archiveDir)).toBe(false);
    writeFileSync(logFile, "");
    archive();
    expect(existsSync(archiveDir)).toBe(false);
  });

  it("deletes archives older than keepDays, keeps newer and unrelated files", () => {
    mkdirSync(archiveDir);
    for (const f of ["forgequor-2026-11-14.log", "forgequor-2026-11-15.log", "forgequor-2026-10-01.log", "notes.txt", "forgequor-latest.log"]) {
      writeFileSync(join(archiveDir, f), "x");
    }
    archive(14);
    expect(readdirSync(archiveDir).sort()).toEqual(["forgequor-2026-11-15.log", "forgequor-latest.log", "notes.txt"]);
  });

  it("applies the retention even when there is nothing to archive", () => {
    mkdirSync(archiveDir);
    writeFileSync(join(archiveDir, "forgequor-2026-01-01.log"), "old");
    archive(14);
    expect(readdirSync(archiveDir)).toEqual([]);
  });
});

describe("parseLogDays", () => {
  it("defaults to 14 and accepts a positive whole number", () => {
    expect(parseLogDays(undefined)).toBe(14);
    expect(parseLogDays("")).toBe(14);
    expect(parseLogDays("30")).toBe(30);
  });

  it.each(["0", "-3", "abc", "1.5"])("refuses %s", (raw) => {
    expect(() => parseLogDays(raw)).toThrow(/FORGEQUOR_LOG_DAYS/);
  });
});

describe("msUntilNextMidnight", () => {
  it("counts to the next local midnight", () => {
    expect(msUntilNextMidnight(new Date(2026, 10, 29, 23, 0, 0))).toBe(3_600_000);
    expect(msUntilNextMidnight(new Date(2026, 10, 29, 0, 0, 0))).toBe(24 * 3_600_000);
  });
});
