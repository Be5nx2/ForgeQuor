import { spawn } from "node:child_process";
import type { CodeHost, PullRequestState } from "./codehost.js";

/** Runs `gh`, feeding `input` on stdin. Resolves with stdout; rejects with gh's own message. */
function gh(args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("gh", args);
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (c) => (stdout += c));
    child.stderr.setEncoding("utf8").on("data", (c) => (stderr += c));
    child.on("error", (e: NodeJS.ErrnoException) =>
      reject(new Error(e.code === "ENOENT" ? "gh CLI not found on PATH" : `could not start gh: ${e.message}`)));
    child.on("close", (code) =>
      code === 0 ? resolve(stdout.trim()) : reject(new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${stderr.trim() || `exit ${code}`}`)));
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });
}

/** GitHub through the user's authenticated `gh` CLI. Text goes through stdin, never the command line. */
export function createGhCodeHost(): CodeHost {
  return {
    async openPullRequest({ owner, repo, base, head, title, body }) {
      const out = await gh(
        ["pr", "create", "--repo", `${owner}/${repo}`, "--base", base, "--head", head, "--title", title, "--body-file", "-"],
        body,
      );
      const match = /(https:\/\/\S+\/pull\/(\d+))\s*$/.exec(out);
      if (!match) throw new Error(`gh pr create returned an unexpected result: ${out}`);
      return { number: Number(match[2]), url: match[1]! };
    },
    async comment({ owner, repo, number, body }) {
      // `gh pr comment` prints the new comment's link on its last line.
      const out = await gh(["pr", "comment", String(number), "--repo", `${owner}/${repo}`, "--body-file", "-"], body);
      const link = out.split("\n").at(-1)?.trim() ?? "";
      return /^https:\/\/\S+$/.test(link) ? link : null;
    },
    async closePullRequest({ owner, repo, number }) {
      await gh(["pr", "close", String(number), "--repo", `${owner}/${repo}`]);
    },
    async deleteBranch({ owner, repo, branch }) {
      const ref = branch.split("/").map(encodeURIComponent).join("/");
      try {
        await gh(["api", "--method", "DELETE", `repos/${owner}/${repo}/git/refs/heads/${ref}`]);
      } catch (e: any) {
        // Already gone (GitHub answers 422 "Reference does not exist", or 404): nothing left to do.
        if (!/Reference does not exist|HTTP 404|Not Found/i.test(String(e?.message))) throw e;
      }
    },
    async pullRequestState({ owner, repo, number }) {
      const out = await gh(["pr", "view", String(number), "--repo", `${owner}/${repo}`, "--json", "state", "--jq", ".state"]);
      const state = out.trim().toUpperCase();
      if (state === "OPEN") return "open";
      if (state === "MERGED") return "merged";
      if (state === "CLOSED") return "closed";
      throw new Error(`gh pr view returned an unexpected state: ${out}`);
    },
    async openPullRequestOf({ owner, repo, branch }) {
      const out = await gh(["pr", "list", "--repo", `${owner}/${repo}`, "--head", branch, "--state", "open", "--json", "number,title", "--limit", "1"]);
      const [found] = JSON.parse(out || "[]") as Array<{ number: number; title: string }>;
      return found ? { number: found.number, title: found.title } : null;
    },
    async updatePullRequest({ owner, repo, number, title }) {
      await gh(["pr", "edit", String(number), "--repo", `${owner}/${repo}`, "--title", title]);
    },
    async listOpenPRBranches({ owner, repo }) {
      const out = await gh(["pr", "list", "--repo", `${owner}/${repo}`, "--state", "open", "--json", "headRefName", "--limit", "1000"]);
      return (JSON.parse(out || "[]") as Array<{ headRefName: string }>).map((pr) => pr.headRefName);
    },
  };
}
