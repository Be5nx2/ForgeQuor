/** Trying a Run in the Project's own checkout: the commands that put it on the Run's work and back, free of DOM and Vue. */

/** A word the shell reads whole: in single quotes, each quote inside closed, escaped and reopened. */
const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`;

/**
 * The two commands, for the Project's folder and the Run's branch. The Run's worktree holds the branch, so Git refuses to
 * check it out as a branch elsewhere: the checkout takes it detached, and `git switch -` goes back to the branch it was on.
 */
export function tryCommands(localPath: string, branch: string): { tryIt: string; back: string } {
  const folder = `cd ${quoted(localPath)}`;
  return {
    // New files count too: a game editor's new ones would ride along, or stop the switch half-way.
    tryIt: `${folder} && if [ -z "$(git status --porcelain)" ]; then git switch --detach ${quoted(`refs/heads/${branch}`)}; else echo 'Uncommitted changes: commit or stash them first.'; fi`,
    back: `${folder} && git switch --discard-changes -`,
  };
}

/** Whether a Gate offers to try the Run: the final Gate, or any Gate once the Run's branch has commits, while that branch exists. */
export function offersTry(run: { commits: number; branch: string | null; archivedAt: string | null }, gate: { kind: string }): boolean {
  if (!run.branch || run.archivedAt) return false;
  return gate.kind === "final" || run.commits > 0;
}
