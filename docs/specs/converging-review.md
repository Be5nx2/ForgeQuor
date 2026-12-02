# Converging Review

Source: Dogfood Note #19 (Run #23, Yet-Another-Platformer fire bar, 2026-12-01), triaged 2026-12-02. Related: `rg-02` (the Developer reviews its own change first) covers the Developer's side of the same problem.

## Problem Statement

When a Review asks for changes, the Developer fixes them and the Review runs again. The next round does not know what the previous one said: each Reviewer reads the whole change afresh. So every round can find something new in code that was already there, the Developer goes back again, and the loop does not converge.

On Run #23 the Review took six rounds and two Escalations ("The Reviewer still asks for changes after 3 attempts"):
- Round 3 found three code defects.
- Round 5 found a bug that the fix of round 4 introduced, which is the loop working as it should.
- Round 6 found six gaps (spec answers, docs index, `CONTEXT.md`, a diagram arrow, an ADR index row, a sound never wired) that were all already true in rounds 1 to 5.

The human cannot tell a Review that verifies progress from one that starts over, and the Escalation cap is spent on findings that came late, not on findings that stay unfixed.

## Solution

From the second round of a Review in an Iteration, the Reviewers and the Consolidator are given the previous round's Review and the commit it read.

Their job changes accordingly:
1. Check each earlier finding: fixed, not fixed, or fixed in a way that breaks something.
2. Review in full what changed since that commit.
3. Anything else, found in code the previous round already read, blocks only when it is a real defect (see Blocking). Everything else goes into a **Non-blocking** list that does not change the verdict.

The human sees those Non-blocking remarks at the final Gate, so nothing is lost; they just no longer send the Developer around again.

The first round of each Iteration stays a full Review, as today. A new Iteration starts from the human's Feedback, and that Feedback may change what the whole change must satisfy.

## User Stories

1. As the human, I want a Review's second round to check whether the previous findings were fixed, so that I see progress instead of a fresh verdict each time.
2. As the human, I want a later round to review in full what the Developer changed since the last round, so that a fix that breaks something is still caught (as Run #23's round 5 caught the blink overwriting the sleep frame).
3. As the human, I want a remark on code the previous round already read to block only when it is a real defect, so that late findings stop costing a whole round each.
4. As the human, I want the remarks that do not block to stay visible, listed apart, so that I can still act on them at the final Gate.
5. As the human, I want an Escalation for a Review to mean that some findings stay unfixed after the allowed rounds, not that each round found something new.
6. As the human, I want the first round of each Iteration to stay a full Review, so that my Feedback at the final Gate is reviewed against the whole change.
7. As a Reviewer, I want the previous round's Review and the commit it read, so that I can check the earlier findings and read only the new diff in full.
8. As a Reviewer, I want a clear rule for what blocks in code the previous round already read, so that I do not have to choose between silence and another round.
9. As the Consolidator, I want each Reviewer's verdict on the earlier findings, so that I can keep a finding open when one Reviewer says it is not fixed and I confirm it.
10. As the Consolidator, I want the same rule for what blocks, so that a "changes requested" verdict always names something the Developer must fix now.
11. As the Developer, I want the Review that sends me back to separate what is still open from what is new, so that I fix the open findings first and do not rework what was accepted.
12. As the human, I want a Review's Non-blocking remarks gathered at the final Gate (in the Review Brief comment or the Gate's evidence), so that I do not have to open each round to find them.
13. As the human, I want the solo review mode to behave the same, so that the rule does not depend on the mode.
14. As the human, I want a disagreement the Consolidator cannot settle to work as today, so that this change does not touch my review Gate.
15. As the human looking at the Run detail, I want each round's Review to show which earlier findings it closed, so that I can follow the loop (with `pol-12`'s tabs).
16. As the human, I want a Run that started before this change to keep reviewing as it did, so that a Run waiting at its review does not change rules midway.

## Implementation Decisions

- **Seam: the Review Step type.** Nothing else changes: the Developer still gets the Review that asked for changes as its reason to go back, the engine's loop and `max_attempts` stay as they are.
- **A round.** One attempt of the Review Step within an Iteration. The first round is the first attempt of the Iteration, or the first after a human Feedback on a review Gate. Every later round is a "follow-up round".
- **What a Review records.** Each Review keeps the commit it read (the branch head when the round started). Schema change: a nullable column on reviews. Older rows have none, so a Run with no recorded commit behaves as today (user story 16).
- **What a follow-up round is given.** In its prompt:
  - the previous round's final Review (the Consolidator's, or the only Reviewer's in solo);
  - the commit that Review read;
  - the command to see what changed since: `git diff <that commit>..HEAD`.

  It still gets the task, the spec or summary, and the human's Feedback, as today.
- **What a follow-up round is told** (instructions shared by Reviewers and Consolidator):
  - First, for each earlier finding, say fixed, not fixed, or fixed but broke something, after checking the code.
  - Then review the change since the commit in full, with the usual rules.
  - In code the previous round already read, report only a blocking defect as a finding; put any other remark under Non-blocking.
- **Blocking** (one shared definition, used by both the Reviewer and the Consolidator instructions):
  - a confirmed behaviour that contradicts the spec, the summary or the human's Feedback;
  - a crash or a bug on a normal path;
  - a test that leaves its sandbox (the existing rule);
  - an earlier finding still not fixed.

  Docs, naming, style and structure remarks on code already read are Non-blocking. The Project's own guides may say more about severity, but they do not override this rule for a follow-up round.
- **Review format.** Two new sections, both optional so a first round's format is unchanged:
  - `Earlier findings:` one line per finding of the previous round, with its status;
  - `Non-blocking:` remarks that do not change the verdict.

  The verdict rule: "changes requested" only when Findings holds a blocking item. The parser keeps reading the verdict as today and treats both sections as plain text in the body.
- **Where Non-blocking remarks surface.** The Review Brief comment Forgequor posts on the pull request gets a "Left for later" section. It gathers the Non-blocking remarks of every round of the last Iteration, deduplicated by the Consolidator's latest Review. The final Gate's evidence links to it.
- **No new Step, Seat or Gate kind.** Built-in Workflows are unchanged. A Project Workflow with a `review` Step gets the behaviour too.

## Testing Decisions

- Test through the Forge, as the review tests do today: scripted Reviewer and Consolidator Runners, a temporary repository, a Run that goes round twice.
- Assert on what the Agents are given and what the Run does, never on prompt wording beyond the key facts:
  - a follow-up round's prompt names the previous Review and its commit;
  - the first round's prompt does not;
  - a new Iteration starts with a full round;
  - a Run whose Reviews have no recorded commit stays as today.
- Assert the verdict flow is unchanged: a follow-up round that only lists Non-blocking remarks with a pass verdict ends the loop; one with an earlier finding not fixed sends the Developer back with it.
- Assert the Review Brief comment gathers the Non-blocking remarks of the Iteration's rounds.
- Prior art: `tests/forge/review.test.ts` (duo and solo rounds, retries of a missing verdict), `tests/forge/autopilot-art.test.ts` (a Consolidator disagreement), `tests/forge/publish-title.test.ts` (what publish posts).

## Out of Scope

- Changing `max_attempts` or how the engine counts rounds: the Checks counting their passed runs too (seen on Run #23) is a separate problem, not triaged (kept to see if it comes back).
- Letting a Reviewer run the tests or the game.
- The Run detail's per-round tabs (`pol-12`). This spec only makes each round's Review say which earlier findings it closed.
- Any change to the Orchestrator's decisions on Autopilot beyond reading the new sections as part of the Review.

## Further Notes

- `rg-02` asks the Developer to review its own change before the Review Brief, so the first round should already find less. Together they attack the loop from both ends.
- Run #23 stays waiting at its final Gate as the example: its six rounds of Reviews are the reference for what a follow-up round should have said.
