import type { CodeHost, PullRequestInput, PullRequestState } from "../../src/codehost/codehost.js";

export interface RecordedPullRequest extends PullRequestInput {
  number: number;
  url: string;
  comments: string[];
  state: PullRequestState;
}

export interface UpdatedPullRequest {
  owner: string;
  repo: string;
  number: number;
  title: string;
}

/** An in-memory GitHub: records the pull requests opened and the comments posted on them. */
export function createFakeCodeHost(): CodeHost & { pullRequests: RecordedPullRequest[]; updatedPullRequests: UpdatedPullRequest[]; failWith: (message: string | null) => void; setState: (number: number, state: PullRequestState) => void; failStateReads: (message: string | null) => void; deletedBranches: { owner: string; repo: string; branch: string }[]; failBranchDeletion: (message: string | null) => void; failStateReadOf: (number: number, message: string | null) => void } {
  const pullRequests: RecordedPullRequest[] = [];
  const updatedPullRequests: UpdatedPullRequest[] = [];
  let failure: string | null = null;
  let readFailure: string | null = null;
  let deletionFailure: string | null = null;
  const readFailures = new Map<number, string>();
  const deletedBranches: { owner: string; repo: string; branch: string }[] = [];
  return {
    pullRequests,
    updatedPullRequests,
    deletedBranches,
    failBranchDeletion: (message) => {
      deletionFailure = message;
    },
    failWith: (message) => {
      failure = message;
    },
    setState: (number, state) => {
      pullRequests.find((p) => p.number === number)!.state = state;
    },
    failStateReadOf: (number, message) => {
      if (message === null) readFailures.delete(number);
      else readFailures.set(number, message);
    },
    failStateReads: (message) => {
      readFailure = message;
    },
    async openPullRequest(input) {
      if (failure) throw new Error(failure);
      const number = pullRequests.length + 1;
      const url = `https://github.com/${input.owner}/${input.repo}/pull/${number}`;
      pullRequests.push({ ...input, number, url, comments: [], state: "open" });
      return { number, url };
    },
    async comment({ number, body }) {
      const pr = pullRequests.find((p) => p.number === number)!;
      pr.comments.push(body);
      return `${pr.url}#issuecomment-${pr.comments.length}`;
    },
    async closePullRequest({ number }) {
      pullRequests.find((p) => p.number === number)!.state = "closed";
    },
    async deleteBranch(input) {
      if (deletionFailure) throw new Error(deletionFailure);
      deletedBranches.push(input);
    },
    async pullRequestState({ number }) {
      if (readFailure) throw new Error(readFailure);
      if (readFailures.has(number)) throw new Error(readFailures.get(number));
      return pullRequests.find((p) => p.number === number)!.state;
    },
    async openPullRequestOf({ owner, repo, branch }) {
      const pr = pullRequests.find((p) => p.owner === owner && p.repo === repo && p.head === branch && p.state === "open");
      return pr ? { number: pr.number, title: pr.title } : null;
    },
    async updatePullRequest({ owner, repo, number, title }) {
      const pr = pullRequests.find((p) => p.number === number)!;
      pr.title = title;
      updatedPullRequests.push({ owner, repo, number, title });
    },
    async listOpenPRBranches({ owner, repo }) {
      return pullRequests.filter((p) => p.owner === owner && p.repo === repo && p.state === "open").map((p) => p.head);
    },
  };
}
