import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inspectRepository, RegistrationError } from "../../src/forge/workspace.js";
import { createRepoWithBareRemote, createTempRepo, git } from "../harness/git.js";

const cleanups: Array<() => void> = [];

afterEach(() => cleanups.splice(0).forEach((c) => c()));

/**
 * Wraps git so no test ever reaches GitHub: `remote get-url origin` returns a GitHub URL, and the one `ls-remote` call
 * the code is expected to make (`ls-remote --symref origin HEAD`) is answered by the local bare repo when there is one,
 * or fails like an unreachable remote when there is none. Any other `ls-remote` call fails too. Every `ls-remote` call
 * is recorded, so a test can check the code really asked the remote.
 */
function shimGit(opts: { githubUrl: string; bare?: string }): { lsRemoteCalls: () => string[] } {
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "forgequor-fakegit-"));
  const log = join(dir, "ls-remote.log");
  const esc = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  writeFileSync(
    join(dir, "git"),
    `#!/bin/sh
REAL=${esc(realGit)}
BARE=${esc(opts.bare ?? "")}
GURL=${esc(opts.githubUrl)}
LOG=${esc(log)}
if [ "$1" = "remote" ] && [ "$2" = "get-url" ] && [ "$3" = "origin" ]; then
  printf '%s\\n' "$GURL"
  exit 0
fi
if [ "$1" = "ls-remote" ]; then
  printf '%s\\n' "$*" >> "$LOG"
  if [ "$*" = "ls-remote --symref origin HEAD" ] && [ -n "$BARE" ]; then
    exec "$REAL" ls-remote --symref "$BARE" HEAD
  fi
  echo "fatal: unable to access remote" >&2
  exit 128
fi
exec "$REAL" "$@"
`,
  );
  chmodSync(join(dir, "git"), 0o755);
  const origPath = process.env.PATH!;
  process.env.PATH = `${dir}:${origPath}`;
  cleanups.push(() => {
    process.env.PATH = origPath;
    rmSync(dir, { recursive: true, force: true });
  });
  return { lsRemoteCalls: () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : []) };
}

describe("inspectRepository default branch", () => {
  it("reads the default branch via git ls-remote when refs/remotes/origin/HEAD is not set locally", async () => {
    const { repo, remote } = createRepoWithBareRemote({ remote: "git@github.com:acme/ls-test.git" });
    cleanups.push(repo.cleanup, remote.cleanup);
    remote.setDefaultBranch("develop");
    git(repo.path, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
    const fakeGit = shimGit({ githubUrl: "git@github.com:acme/ls-test.git", bare: remote.bare });

    const facts = await inspectRepository(repo.path);

    expect(facts.defaultBranch).toBe("develop");
    expect(fakeGit.lsRemoteCalls()).toEqual(["ls-remote --symref origin HEAD"]);
  });

  it("throws a RegistrationError mentioning 'git remote set-head origin -a' when neither symbolic-ref nor ls-remote can answer", async () => {
    const repo = createTempRepo({ remote: "git@github.com:acme/no-head.git" });
    cleanups.push(repo.cleanup);
    git(repo.path, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
    // ls-remote fails like an unreachable remote, without touching the network.
    const fakeGit = shimGit({ githubUrl: "git@github.com:acme/no-head.git" });

    let err!: unknown;
    try {
      await inspectRepository(repo.path);
    } catch (e) {
      err = e;
    }

    expect(err).toBeInstanceOf(RegistrationError);
    expect((err as Error).message).toMatch(/remote set-head origin -a/);
    // It really asked the remote before giving up.
    expect(fakeGit.lsRemoteCalls()).toEqual(["ls-remote --symref origin HEAD"]);
  });
});
