import { describe, expect, it } from "vitest";
import { leftForLaterOf, leftForLaterSection, nonBlockingOf } from "../../src/forge/left-for-later.js";
import type { Review } from "../../src/forge/types.js";

/** What a Review left for later (cr-03): read from its "Non-blocking:" section, gathered over the rounds of an Iteration. */

const round = (body: string, id = 1): Review => ({ id, iteration: 1, stepId: "review", attempt: id, author: "reviewer-a", verdict: "pass", body, final: true, commit: null, createdAt: new Date() });

describe("nonBlockingOf", () => {
  it("reads each bullet of the Non-blocking section, with the lines that continue it, up to the next section", () => {
    const body = "Summary: Fine.\n\nFindings:\n- None.\n\nNon-blocking:\n- docs/README.md - the index\n  lacks a row.\n* src/a.ts:3 - `n` could be `jumps`.\n\nDoubts: None.";
    expect(nonBlockingOf(body)).toEqual(["docs/README.md - the index lacks a row.", "src/a.ts:3 - `n` could be `jumps`."]);
  });

  it("reads a bold heading and a remark on the heading's own line", () => {
    expect(nonBlockingOf("**Non-blocking:** CHANGELOG.md has no line.\n\n**Doubts:** None.")).toEqual(["CHANGELOG.md has no line."]);
  });

  it("finds nothing when the section says None, or when there is no such section", () => {
    expect(nonBlockingOf("Findings:\n- None.\n\nNon-blocking:\n- None.\n\nDoubts: None.")).toEqual([]);
    expect(nonBlockingOf("Non-blocking: None.")).toEqual([]);
    expect(nonBlockingOf("Summary: Fine.\n\nFindings:\n- a.ts:1 - a style remark.")).toEqual([]);
  });
});

describe("leftForLaterOf", () => {
  it("keeps each remark once, the latest round first and its wording", () => {
    const rounds = [round("Non-blocking:\n- Docs index lacks a row\n- old only", 1), round("Non-blocking:\n- docs index lacks  a row.\n- new only", 2)];
    expect(leftForLaterOf(rounds)).toEqual(["docs index lacks  a row.", "new only", "old only"]);
  });

  it("gives no section when no round left anything", () => {
    expect(leftForLaterSection([round("Findings:\n- None.")])).toBe("");
    expect(leftForLaterSection([round("Non-blocking:\n- a remark")])).toMatch(/^## Left for later\n[^]*- a remark$/);
  });
});
