import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inspectRepository, RegistrationError } from "../../src/forge/workspace.js";
import { createRepoWithBareRemote, createTempRepo, git } from "../harness/git.js";

const cleanups: Array<() => void> = [];

afterEach(() => cleanups.splice(0).forEach((c) => c()));

/** Wraps git so ls-remote contacts the local bare repo but remote get-url still returns a GitHub URL. */
function shimGitForLsRemote(barePath: string, githubUrl: string): void {
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "forgequor-fakegit-"));
  const esc = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  writeFileSync(
    join(dir, "git"),
    `#!/bin/sh
REAL=${esc(realGit)}
BARE=${esc(barePath)}
GURL=${esc(githubUrl)}
if [ "$1" = "remote" ] && [ "$2" = "get-url" ] && [ "$3" = "origin" ]; then
  printf '%s\\n' "$GURL"
  exit 0
fi
if [ "$1" = "ls-remote" ]; then
  exec "$REAL" ls-remote --symref "$BARE" HEAD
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
}

describe("inspectRepository default branch", () => {
  it("reads the default branch via git ls-remote when refs/remotes/origin/HEAD is not set locally", async () => {
    const { repo, remote } = createRepoWithBareRemote({ remote: "git@github.com:acme/ls-test.git" });
    cleanups.push(repo.cleanup, remote.cleanup);
    remote.setDefaultBranch("develop");
    git(repo.path, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
    shimGitForLsRemote(remote.bare, "git@github.com:acme/ls-test.git");

    const facts = await inspectRepository(repo.path);

    expect(facts.defaultBranch).toBe("develop");
  });

  it("throws a RegistrationError mentioning 'git remote set-head origin -a' when neither symbolic-ref nor ls-remote can answer", async () => {
    const repo = createTempRepo({ remote: "git@github.com:acme/no-head.git" });
    cleanups.push(repo.cleanup);
    git(repo.path, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD");

    let err!: unknown;
    try {
      await inspectRepository(repo.path);
    } catch (e) {
      err = e;
    }

    expect(err).toBeInstanceOf(RegistrationError);
    expect((err as Error).message).toMatch(/remote set-head origin -a/);
  });
});
