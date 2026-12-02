import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export class RegistrationError extends Error {}

export interface RepositoryFacts {
  /** Repository root (symlinks resolved). */
  root: string;
  remoteOwner: string;
  remoteName: string;
  defaultBranch: string;
}

async function git(cwd: string, ...args: string[]): Promise<string | null> {
  try {
    return (await run("git", args, { cwd })).stdout.trim();
  } catch {
    return null;
  }
}

/** Parses `git@github.com:o/n.git`, `https://github.com/o/n(.git)` and `ssh://git@github.com/o/n.git`. */
export function parseGitHubRemote(url: string): { owner: string; name: string } | null {
  const m = url.match(/^(?:git@github\.com:|(?:https?|ssh|git):\/\/(?:[^@/]+@)?github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/);
  return m ? { owner: m[1]!, name: m[2]! } : null;
}

/** Reads what Forgequor needs to know about a local repository, or throws a RegistrationError saying why not. */
export async function inspectRepository(path: string): Promise<RepositoryFacts> {
  if (!existsSync(path)) throw new RegistrationError(`${path} does not exist.`);
  const root = await git(path, "rev-parse", "--show-toplevel");
  if (!root) throw new RegistrationError(`${path} is not a git repository.`);

  const remoteUrl = await git(root, "remote", "get-url", "origin");
  if (!remoteUrl) throw new RegistrationError(`${root} has no GitHub remote: add an "origin" remote pointing at GitHub.`);
  const remote = parseGitHubRemote(remoteUrl);
  if (!remote) throw new RegistrationError(`The "origin" remote (${remoteUrl}) is not a GitHub remote.`);

  const defaultBranch =
    (await git(root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"))?.replace(/^origin\//, "") ??
    (await git(root, "ls-remote", "--symref", "origin", "HEAD"))?.match(/^ref: refs\/heads\/(\S+)\s+HEAD/m)?.[1];
  return {
    root: realpathSync(root),
    remoteOwner: remote.owner,
    remoteName: remote.name,
    // What the remote says when it can be read; "main" otherwise, the Project's Main branch setting changing it later.
    defaultBranch: defaultBranch ?? "main",
  };
}

/** Hidden folder at the root of each worktree where Agents leave Run Notes. Never committed. */
export const RUN_NOTES_DIR = ".forgequor";
/** Where the Developer writes the Review Brief, relative to the worktree. */
export const REVIEW_BRIEF_FILE = `${RUN_NOTES_DIR}/review-brief.md`;
/** Where the Developer writes the pull request title (one line, ≤72 chars), relative to the worktree. */
export const PR_TITLE_FILE = `${RUN_NOTES_DIR}/pr-title.md`;

async function gitOrThrow(cwd: string, ...args: string[]): Promise<string> {
  try {
    return (await run("git", args, { cwd })).stdout.trim();
  } catch (e: any) {
    const detail = String(e.stderr ?? e.message).trim();
    throw new Error(`git ${args[0]} failed: ${detail}`);
  }
}

export function slugify(text: string, max = 40): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/** Adds `patterns` to the repository's local exclude file (those not there yet), so they are never committed and the Project's own files stay as they are. */
export async function excludeFromGit(worktreePath: string, ...patterns: string[]): Promise<void> {
  const exclude = resolve(worktreePath, await gitOrThrow(worktreePath, "rev-parse", "--git-path", "info/exclude"));
  mkdirSync(dirname(exclude), { recursive: true });
  const current = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  const lines = new Set(current.split("\n"));
  const missing = patterns.filter((p) => !lines.has(p));
  if (missing.length) appendFileSync(exclude, `${current && !current.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`);
}

/**
 * Creates `branch` in a new worktree at `worktreePath`, from the remote's `baseBranch`, with the Run Notes
 * folder in place and excluded through the repository's local exclude file (no change to the Project's files).
 */
export async function createRunWorktree(opts: {
  repoRoot: string;
  baseBranch: string;
  branch: string;
  worktreePath: string;
}): Promise<void> {
  const { repoRoot, baseBranch, branch, worktreePath } = opts;
  mkdirSync(dirname(worktreePath), { recursive: true });
  await gitOrThrow(repoRoot, "worktree", "add", "-b", branch, worktreePath, `origin/${baseBranch}`);

  await excludeFromGit(worktreePath, `${RUN_NOTES_DIR}/`);
  mkdirSync(join(worktreePath, RUN_NOTES_DIR), { recursive: true });
}

/** Whether `path` exists on the remote's `branch` as last fetched. */
export async function existsInBranch(repoRoot: string, branch: string, path: string): Promise<boolean> {
  return (await git(repoRoot, "cat-file", "-e", `origin/${branch}:${path}`)) !== null;
}

/** Whether `path` is in the worktree's checked-out commit (what the Run started from, before it committed anything). */
export async function existsAtHead(worktreePath: string, path: string): Promise<boolean> {
  return (await git(worktreePath, "cat-file", "-e", `HEAD:${path}`)) !== null;
}

/** The text of `path` on the remote's `branch` as last fetched, or null when it is not there. */
export async function readInBranch(repoRoot: string, branch: string, path: string): Promise<string | null> {
  try {
    return (await run("git", ["show", `origin/${branch}:${path}`], { cwd: repoRoot, maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch {
    return null;
  }
}

/** Every file path of the remote's `branch` as last fetched, sorted. */
export async function listInBranch(repoRoot: string, branch: string): Promise<string[]> {
  try {
    // NUL-separated so that names with special characters come back as they are; the buffer is large for big repositories.
    const { stdout } = await run("git", ["ls-tree", "-r", "-z", "--name-only", `origin/${branch}`], { cwd: repoRoot, maxBuffer: 256 * 1024 * 1024 });
    return stdout.split("\0").filter(Boolean);
  } catch {
    return [];
  }
}

/** Commits whatever the Developer left uncommitted. Returns true if a commit was made. */
export async function commitLeftovers(worktreePath: string, message: string): Promise<boolean> {
  await gitOrThrow(worktreePath, "add", "-A");
  if (!(await gitOrThrow(worktreePath, "status", "--porcelain"))) return false;
  await gitOrThrow(worktreePath, "commit", "-q", "-m", message);
  return true;
}

/** Commits exactly these paths (and whatever else is staged is left out). Returns true if a commit was made; false when they have no change to commit. */
export async function commitPaths(worktreePath: string, paths: string[], message: string): Promise<boolean> {
  await gitOrThrow(worktreePath, "add", "--", ...paths);
  if (!(await gitOrThrow(worktreePath, "status", "--porcelain", "--", ...paths))) return false;
  await gitOrThrow(worktreePath, "commit", "-q", "-m", message, "--", ...paths);
  return true;
}

/** Run Notes paths that some commit of the branch (since `baseBranch`) adds. Empty when the branch is clean. */
export async function runNotesInBranch(worktreePath: string, baseBranch: string): Promise<string[]> {
  const out = await gitOrThrow(
    worktreePath, "log", "--name-only", "--diff-filter=A", "--format=", `origin/${baseBranch}..HEAD`, "--", RUN_NOTES_DIR,
  );
  return [...new Set(out.split("\n").filter(Boolean))];
}

/** The heads of the remote `origin` as it answers now, by name, with their commit; null when the remote cannot be asked. One round trip, nothing fetched. */
export async function remoteHeads(repoRoot: string): Promise<Map<string, string> | null> {
  const out = await git(repoRoot, "ls-remote", "--heads", "origin");
  if (out === null) return null;
  const heads = new Map<string, string>();
  for (const line of out.split("\n")) {
    const [sha, ref] = line.split("\t");
    if (sha && ref?.startsWith("refs/heads/")) heads.set(ref.slice("refs/heads/".length), sha);
  }
  return heads;
}

/** The remote's branches as last fetched into the clone (`origin/*`, without `origin/HEAD`), sorted. No call to the remote. */
export async function fetchedBranches(repoRoot: string): Promise<string[]> {
  const out = await git(repoRoot, "for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes/origin");
  return (out ?? "").split("\n").filter((n) => n && n !== "HEAD").sort();
}

/** Whether git takes `name` for a branch name (`git check-ref-format --branch`): no pattern, no `..`, no leading `-`... Local, no network. */
export async function isBranchName(repoRoot: string, name: string): Promise<boolean> {
  return !name.startsWith("-") && (await git(repoRoot, "check-ref-format", "--branch", name)) !== null;
}

/** Forgets `origin/<branch>` in the clone (a branch the remote no longer has). Touches only remote-tracking refs. */
export async function forgetFetchedBranch(repoRoot: string, branch: string): Promise<void> {
  await gitOrThrow(repoRoot, "update-ref", "-d", `refs/remotes/origin/${branch}`);
}

/** The commit of `origin/<branch>` as last fetched into the clone, or null when it was never fetched. */
export async function fetchedCommit(repoRoot: string, branch: string): Promise<string | null> {
  return git(repoRoot, "rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`);
}

/** How many commits the local `branch` has that `origin/<base>` has not, in the clone; 0 when either cannot be read. */
export async function commitsAhead(repoRoot: string, branch: string, base: string): Promise<number> {
  return Number(await git(repoRoot, "rev-list", "--count", `refs/remotes/origin/${base}..refs/heads/${branch}`)) || 0;
}

/** Whether the remote `origin` holds `branch`; null when it cannot be told (no network, no remote). */
export async function remoteHasBranch(repoRoot: string, branch: string): Promise<boolean | null> {
  const out = await git(repoRoot, "ls-remote", "--heads", "origin", `refs/heads/${branch}`);
  // ls-remote reads its pattern as a glob: only the exact name counts.
  return out === null ? null : out.split("\n").some((l) => l.split("\t")[1] === `refs/heads/${branch}`);
}

/** Fetches `branch` of the remote into `origin/<branch>` whatever the clone's fetch refspec, so what is read from it is the remote's now. */
export async function fetchBranch(repoRoot: string, branch: string): Promise<void> {
  await gitOrThrow(repoRoot, "fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
}

/**
 * Removes a Run's worktree folder and its local branch, and prunes the repository's worktree list. A target already
 * gone counts as done; a step that fails does not stop the others. Returns what could not be removed, in words.
 */
export async function removeRunWorktree(opts: { repoRoot: string; worktreePath: string | null; branch: string | null }): Promise<string[]> {
  const { repoRoot, worktreePath, branch } = opts;
  const problems: string[] = [];
  if (worktreePath) {
    const viaGit = await gitOrThrow(repoRoot, "worktree", "remove", "--force", worktreePath).then(() => null, (e: Error) => e.message);
    // Git refuses a folder it does not know (or cannot clean): the folder goes anyway.
    let rmError: string | null = null;
    try {
      rmSync(worktreePath, { recursive: true, force: true });
    } catch (e: any) {
      rmError = e.message;
    }
    if (existsSync(worktreePath)) problems.push(`worktree ${worktreePath}: ${rmError ?? viaGit ?? "still there"}`);
  }
  await git(repoRoot, "worktree", "prune");
  if (branch && (await git(repoRoot, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`)) !== null) {
    try {
      await gitOrThrow(repoRoot, "branch", "-D", branch);
    } catch (e: any) {
      problems.push(`branch ${branch}: ${e.message}`);
    }
  }
  return problems;
}

/**
 * The Run folders (`run-<id>`) found two levels under the worktrees root, where Forgequor puts them
 * (`<root>/<project>-<id>/run-<id>`): real folders only, never a link, and nothing else.
 */
export function runFoldersUnder(root: string): Array<{ runId: number; path: string; projectId: number | null }> {
  const found: Array<{ runId: number; path: string; projectId: number | null }> = [];
  const folders = (dir: string) => {
    try {
      return readdirSync(dir).filter((n) => lstatSync(join(dir, n)).isDirectory());
    } catch {
      return [];
    }
  };
  for (const projectDir of folders(root)) {
    const projectId = /-(\d+)$/.exec(projectDir)?.[1];
    for (const name of folders(join(root, projectDir))) {
      const m = /^run-(\d+)$/.exec(name);
      if (m) found.push({ runId: Number(m[1]), path: join(root, projectDir, name), projectId: projectId ? Number(projectId) : null });
    }
  }
  return found;
}

/** Pushes the Run's branch to `origin`. */
export async function pushBranch(worktreePath: string, branch: string): Promise<void> {
  await gitOrThrow(worktreePath, "push", "-q", "origin", `${branch}:refs/heads/${branch}`);
}

/** The Review Brief the Developer wrote, or null when there is none (or it is blank). */
export function readReviewBrief(worktreePath: string): string | null {
  const file = join(worktreePath, REVIEW_BRIEF_FILE);
  if (!existsSync(file)) return null;
  const text = readFileSync(file, "utf8");
  return text.trim() ? text : null;
}

/**
 * Every file the worktree changed against its Base branch, for the Checks' choice (`checksToRun`): committed on the
 * branch, changed but not committed, and new files git does not ignore; a moved file counts at its old and its new
 * path. Null when git cannot tell (the base ref missing...), so the caller can fail closed. Read-only.
 */
export async function filesChangedInWorktree(worktreePath: string, baseBranch: string): Promise<string[] | null> {
  try {
    const names = async (...args: string[]) => (await run("git", args, { cwd: worktreePath })).stdout.split("\0").filter(Boolean);
    const files = [
      ...(await names("diff", "--name-only", "--no-renames", "-z", `origin/${baseBranch}...HEAD`)),
      ...(await names("diff", "--name-only", "--no-renames", "-z", "HEAD")),
      ...(await names("ls-files", "--others", "--exclude-standard", "-z")),
    ];
    return [...new Set(files)].sort();
  } catch {
    return null;
  }
}

/** The files the Run's branch changed against its Base branch (`git diff --name-only` read-only). Returns `[]` on a git error or a clean branch — never throws. */
export async function changedFilesInRun(worktreePath: string, baseBranch: string): Promise<string[]> {
  try {
    const { stdout } = await run("git", ["diff", "--name-only", "-z", `origin/${baseBranch}...HEAD`], { cwd: worktreePath });
    return stdout.split("\0").filter(Boolean).sort();
  } catch {
    return [];
  }
}

/**
 * The pull request title the Developer wrote, or null when the file is absent, blank, has more than one
 * non-empty line, or the line exceeds 72 characters.
 */
export function readPrTitle(worktreePath: string): string | null {
  const file = join(worktreePath, PR_TITLE_FILE);
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length !== 1) return null;
  const line = lines[0]!;
  return line.length <= 72 ? line : null;
}

/** A repository-relative path, tidied: no leading or trailing slash. Throws when it is empty, absolute or climbs out of the repository. */
export function repositoryPath(value: string): string {
  const path = value.trim().replace(/\/+$/, "");
  if (!path || path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => part === ".." || part === "." || part === "")) {
    throw new Error(`"${value.trim()}" is not a path inside the repository.`);
  }
  return path;
}

/** How the worktree stands outside the Run Notes: the commit it is at, and a fingerprint of each changed or untracked file. */
export interface WorktreeSnapshot {
  head: string;
  files: Map<string, string>;
}

/** Takes the snapshot a read-only Step is compared against. The Run Notes folder is left out. */
export async function snapshotWorktree(worktreePath: string): Promise<WorktreeSnapshot> {
  const head = await gitOrThrow(worktreePath, "rev-parse", "HEAD");
  const { stdout } = await run("git", ["status", "--porcelain", "-z", "-uall"], { cwd: worktreePath, maxBuffer: 64 * 1024 * 1024 });
  const files = new Map<string, string>();
  const entries = stdout.split("\0").filter(Boolean);
  for (let i = 0; i < entries.length; i++) {
    const status = entries[i]!.slice(0, 2);
    const path = entries[i]!.slice(3);
    // A rename lists the old path as the next entry.
    if (status.includes("R") || status.includes("C")) files.set(entries[++i]!, "renamed");
    if (path === RUN_NOTES_DIR || path.startsWith(`${RUN_NOTES_DIR}/`)) continue;
    const file = join(worktreePath, path);
    files.set(path, existsSync(file) ? createHash("sha1").update(readFileSync(file)).digest("hex") : "missing");
  }
  return { head, files };
}

/** The paths outside the Run Notes that differ between two snapshots of the same worktree, sorted. */
export async function changesBetween(worktreePath: string, before: WorktreeSnapshot, after: WorktreeSnapshot): Promise<string[]> {
  const changed = new Set<string>();
  for (const path of new Set([...before.files.keys(), ...after.files.keys()])) {
    if (before.files.get(path) !== after.files.get(path)) changed.add(path);
  }
  if (before.head !== after.head) {
    const out = await gitOrThrow(worktreePath, "diff", "--name-only", "-z", before.head, after.head);
    for (const path of out.split("\0").filter(Boolean)) if (path !== RUN_NOTES_DIR && !path.startsWith(`${RUN_NOTES_DIR}/`)) changed.add(path);
    if (!changed.size) changed.add(`(HEAD moved from ${before.head.slice(0, 7)} to ${after.head.slice(0, 7)})`);
  }
  return [...changed].sort();
}

/** The trailer that marks a commit as the squash of one branch by a `combine` Run, so a restarted Run knows what is done. */
export const COMBINED_BRANCH_TRAILER = "Combined-Branch";

/** The branches already squashed into the worktree's branch since `baseBranch`, oldest first (read from their trailer). */
export async function combinedBranches(worktreePath: string, baseBranch: string): Promise<string[]> {
  const out = await gitOrThrow(worktreePath, "log", "--reverse", `--format=%(trailers:key=${COMBINED_BRANCH_TRAILER},valueonly)`, `origin/${baseBranch}..HEAD`);
  return out.split("\n").map((l) => l.trim()).filter(Boolean);
}

/**
 * Squash-merges `origin/<branch>` into the worktree, leaving the result staged and uncommitted. Returns the files left
 * in conflict (empty when it applied cleanly). The worktree must be clean.
 */
export async function squashBranch(worktreePath: string, branch: string): Promise<string[]> {
  const applied = (await git(worktreePath, "merge", "--squash", "--no-commit", `origin/${branch}`)) !== null;
  const conflicts = await unmergedFiles(worktreePath);
  // A merge that failed with nothing in conflict (no such ref, unrelated histories) is no squash at all: never record it as applied.
  if (!applied && !conflicts.length) throw new Error(`git merge --squash origin/${branch} failed with no conflict to resolve.`);
  return conflicts;
}

/** Files git still holds in conflict in the worktree. */
export async function unmergedFiles(worktreePath: string): Promise<string[]> {
  return (await gitOrThrow(worktreePath, "diff", "--name-only", "--diff-filter=U")).split("\n").filter(Boolean);
}

/** Of `files`, those that still hold conflict markers. */
export function filesWithConflictMarkers(worktreePath: string, files: string[]): string[] {
  return files.filter((f) => {
    const path = join(worktreePath, f);
    return existsSync(path) && /^(<<<<<<<|>>>>>>>) /m.test(readFileSync(path, "utf8"));
  });
}

/** Commits everything staged or changed as the squash of `branch`, with its trailer (an empty commit when nothing changed). */
export async function commitSquash(worktreePath: string, branch: string, message: string): Promise<void> {
  await gitOrThrow(worktreePath, "add", "-A");
  await gitOrThrow(worktreePath, "commit", "-q", "--allow-empty", "-m", message, "-m", `${COMBINED_BRANCH_TRAILER}: ${branch}`);
}

/** Puts the worktree back at its last commit, dropping a squash that could not be finished. */
export async function dropSquash(worktreePath: string): Promise<void> {
  await gitOrThrow(worktreePath, "reset", "-q", "--hard", "HEAD");
  await gitOrThrow(worktreePath, "clean", "-q", "-fd", "-e", RUN_NOTES_DIR);
}

/** What `origin/<branch>` changes against `origin/<baseBranch>`, file by file (`git diff --stat`). */
export async function branchDiffStat(repoRoot: string, branch: string, baseBranch: string): Promise<string> {
  return gitOrThrow(repoRoot, "diff", "--stat", `origin/${baseBranch}...origin/${branch}`);
}

/** The subjects of the commits `origin/<branch>` has and `origin/<baseBranch>` has not, oldest first. */
export async function branchCommitSubjects(repoRoot: string, branch: string, baseBranch: string): Promise<string[]> {
  return (await gitOrThrow(repoRoot, "log", "--reverse", "--format=%s", `origin/${baseBranch}..origin/${branch}`)).split("\n").filter(Boolean);
}
