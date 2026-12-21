export interface PullRequestInput {
  owner: string;
  repo: string;
  /** Branch the pull request targets (the Project's default branch). */
  base: string;
  /** Branch holding the work, already pushed. */
  head: string;
  title: string;
  body: string;
}

export type PullRequestState = "open" | "merged" | "closed";

export interface PullRequestRef {
  number: number;
  url: string;
}

/** The seam between Forge core and a code host (GitHub through `gh`). */
export interface CodeHost {
  /** Opens a pull request, ready for review. Rejects with the host's error message. */
  openPullRequest(input: PullRequestInput): Promise<PullRequestRef>;
  /** Posts a comment on a pull request. Resolves to the comment's link, or null when the host gives none. */
  comment(input: { owner: string; repo: string; number: number; body: string }): Promise<string | null>;
  /** Closes a pull request without merging it. The branch is left alone. */
  closePullRequest(input: { owner: string; repo: string; number: number }): Promise<void>;
  /** Deletes a branch from the remote repository. A branch that is already gone counts as deleted. */
  deleteBranch(input: { owner: string; repo: string; branch: string }): Promise<void>;
  /** Reads whether a pull request is still open, was merged, or was closed without merging. */
  pullRequestState(input: { owner: string; repo: string; number: number }): Promise<PullRequestState>;
  /** The open pull request whose head is `branch`, with its title; null when there is none. */
  openPullRequestOf(input: { owner: string; repo: string; branch: string }): Promise<{ number: number; title: string } | null>;
  /** Updates the title of an existing pull request. */
  updatePullRequest(input: { owner: string; repo: string; number: number; title: string }): Promise<void>;
  /** All head branch names that have an open pull request on the repository, regardless of target. */
  listOpenPRBranches(input: { owner: string; repo: string }): Promise<string[]>;
}
