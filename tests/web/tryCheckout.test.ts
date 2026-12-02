import { describe, expect, it } from "vitest";
import { offersTry, tryCommands } from "../../web/src/tryCheckout.js";

const BRANCH = "forgequor/23-implement-the-fire-bar-trap-as-specified";

describe("the commands to try a Run in the Project's own checkout", () => {
  it("switch the checkout, detached, to the Run's branch, unless it has uncommitted changes or new files", () => {
    const { tryIt } = tryCommands("/Users/me/Yet-Another-Platformer", BRANCH);

    expect(tryIt).toBe(
      `cd '/Users/me/Yet-Another-Platformer' && if [ -z "$(git status --porcelain)" ]; then git switch --detach 'refs/heads/${BRANCH}'; else echo 'Uncommitted changes: commit or stash them first.'; fi`,
    );
  });

  it("go back to the branch it was on, throwing away what the editor re-saved", () => {
    expect(tryCommands("/Users/me/game", BRANCH).back).toBe("cd '/Users/me/game' && git switch --discard-changes -");
  });

  it("quote a folder with spaces or quotes so the shell reads it whole", () => {
    expect(tryCommands("/Users/me/My Game's folder", BRANCH).back).toBe(`cd '/Users/me/My Game'\\''s folder' && git switch --discard-changes -`);
  });
});

describe("which Gates offer to try the Run", () => {
  const run = (over: { commits?: number; branch?: string | null; archivedAt?: string | null } = {}) => ({ commits: 0, branch: BRANCH, archivedAt: null, ...over });

  it("the final Gate", () => {
    expect(offersTry(run(), { kind: "final" })).toBe(true);
  });

  it("any Gate of a Run whose branch has commits", () => {
    expect(offersTry(run({ commits: 3 }), { kind: "escalation" })).toBe(true);
    expect(offersTry(run({ commits: 0 }), { kind: "escalation" })).toBe(false);
    expect(offersTry(run({ commits: 0 }), { kind: "conversation" })).toBe(false);
  });

  it("none once the Run has no branch to switch to", () => {
    expect(offersTry(run({ branch: null }), { kind: "final" })).toBe(false);
    expect(offersTry(run({ commits: 2, archivedAt: "2026-12-02T10:00:00Z" }), { kind: "final" })).toBe(false);
  });
});
