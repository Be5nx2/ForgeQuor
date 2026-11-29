import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, truncateSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_LOG_DAYS = 14;

export interface ArchiveLogOptions {
  /** The current log (`~/.forgequor/forgequor.log`). */
  logFile: string;
  /** Where the dated archives go (`~/.forgequor/logs`); created when missing. */
  archiveDir: string;
  /** Archives dated more than this many days before `now` are deleted. */
  keepDays: number;
  now: Date;
}

const ARCHIVE_NAME = /^forgequor-(\d{4})-(\d{2})-(\d{2})\.log$/;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** The day's archive name, from the local date. */
function archiveName(day: Date): string {
  return `forgequor-${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}.log`;
}

/** Milliseconds from `now` to the next local midnight (recomputed each time, so a DST change cannot drift it). */
export function msUntilNextMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

/**
 * Copies the log into the archive of the day its lines were written (its last modification, local time; appending when
 * it exists) (appending when it exists) then empties it in place, so a server that keeps
 * the file open in append mode goes on writing safely. Then deletes the archives older than `keepDays` days before `now`.
 */
export function archiveLog({ logFile, archiveDir, keepDays, now }: ArchiveLogOptions): void {
  let size = 0;
  let writtenAt = now;
  try {
    const stat = statSync(logFile);
    size = stat.size;
    writtenAt = stat.mtime;
  } catch {
    /* no log yet */
  }
  if (size > 0) {
    mkdirSync(archiveDir, { recursive: true });
    appendFileSync(join(archiveDir, archiveName(writtenAt)), readFileSync(logFile));
    truncateSync(logFile, 0);
  }

  let names: string[];
  try {
    names = readdirSync(archiveDir);
  } catch {
    return;
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (const name of names) {
    const m = ARCHIVE_NAME.exec(name);
    if (!m) continue;
    const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const ageDays = Math.round((today.getTime() - day.getTime()) / 86_400_000);
    if (ageDays > keepDays) rmSync(join(archiveDir, name), { force: true });
  }
}

/** `FORGEQUOR_LOG_DAYS` as a number of days: unset gives the default; a bad value throws with the message to show. */
export function parseLogDays(raw: string | undefined): number {
  if (!raw) return DEFAULT_LOG_DAYS;
  const days = Number(raw);
  if (!Number.isInteger(days) || days <= 0) {
    throw new Error(`FORGEQUOR_LOG_DAYS must be a positive whole number of days, got "${raw}".`);
  }
  return days;
}
