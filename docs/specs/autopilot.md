# Autopilot

Source: the human's wish to run a complete **Workflow** without answering its **Gates**, the way a Claude Opus session orchestrates Forgequor's own roadmap by hand today. Grilled on 2026-11-28 (five rounds). Vocabulary: `GLOSSARY.md` (Autopilot, Orchestrator, Delegated Decision, Hand-back, Directives are new). Builds on the Gate kinds of `docs/specs/m3b-the-team.md`, the Seats of `docs/specs/m4-comfort.md` and the effort level of `docs/specs/seat-effort.md`. Decision recorded in `docs/adr/0009-an-orchestrator-agent-can-decide-gates.md`.

## Problem Statement

A **Run** stops at every **Gate** until the human answers: the Griller's questions, the spec, the **Assets**, the final review, each **Escalation**, a Consolidator disagreement. For a feature the human is called back five or six times, often to say "yes, go on" or to repeat what the Griller already recommended. Meanwhile the human already does this work by sitting in a Claude Opus session that reads the same material and answers for them. Forgequor cannot do it by itself, so a Run is only as fast as the human's attention, and the human cannot launch a Run and walk away.

## Solution

A Run can be launched on **Autopilot**: a flag in New Run, frozen with the Run. Under Autopilot, an **Orchestrator** answers the Run's **Gates** in the human's place. The Orchestrator is a new **Seat** (Claude Opus by default, with its own effort level), kept as one session for the whole Run so it remembers what it approved and rejected. It reads what the other Agents produced (spec, plan, diff, reviews, images, transcripts) and gives back a **Delegated Decision**: the same choices the human has, with a written reasoning. Forgequor validates and executes it exactly like a human decision.

The human stays in control in four ways:

- **Directives**: a free text given at launch that speaks for the human (taste, constraints, what is not negotiable, what to ask about). The Orchestrator reads it at every decision.
- **Gates kept human**: at launch the human can tick Gates (by kind) that Autopilot must leave to them.
- **Hand-back**: the Orchestrator gives a Gate back to the human when it has no logical recommendation on a complex question, when it fails or answers invalidly, when a cap is reached, or when it thinks the Run should be abandoned.
- **Take over**: one button turns Autopilot off for the rest of the Run.

Autopilot never abandons a Run, never merges the final pull request and never changes the Workflow: the same Agents work the same way, only the one who answers the Gates changes. A Run on Autopilot ends **Approved**, waiting for the human's merge, exactly like any other.

A second, independent addition: New Run gets a **Base branch** (default: the Project's default branch), which is both the branch the Run starts from and the branch its pull request targets.

## User Stories

### Launching on Autopilot

1. As the human, I want an Autopilot flag in New Run, so that I can launch a Run and let it go to the pull request without me.
2. As the human, I want the flag off by default, so that no Run is ever delegated by accident.
3. As the human, I want to write Directives at launch, so that the Orchestrator knows my taste, my constraints and what I want to be asked about.
4. As the human, I want Directives to be optional, so that a small Run needs only its task.
5. As the human, I want to keep chosen Gate kinds for myself (conversation, spec, asset, final, review, escalation), so that I can delegate the routine and still read the spec or look at the art myself.
6. As the human, I want New Run to show which Gates of the chosen Workflow will be delegated and which will wait for me, so that I know what the Run will ask of me before I start it.
7. As the human, I want to change the caps (rejections per Gate, conversation turns) at launch, so that one Run can be given more or less rope.
8. As the human, I want the Autopilot settings frozen when the Run starts, so that nothing changes under a Run that is going.
9. As the human, I want the Seats section of New Run to include the Orchestrator, with its Runner, model and effort, so that one Run can use a lighter or heavier judge.
10. As the human, I want New Run to warn me, without blocking, when the Orchestrator's Runner has little **Quota** left, so that I do not start a Run that will pause at its first Gate.
11. As the human, I want Autopilot to work with any Workflow, built-in or Project, so that I do not depend on which Workflow I picked.

### The Orchestrator

12. As the human, I want the Orchestrator to be a Seat on the Team page like the others, so that I set its Runner, model and effort the same way (environment, Team, or one Run).
13. As the human, I want it to default to Claude Opus with a high effort, so that the judge is at least as strong as the Agents it judges.
14. As the human, I want the Orchestrator to keep one session for the whole Run, so that it remembers what it approved, what it rejected and why.
15. As the human, I want the Orchestrator to read what the other Agents wrote (Run Notes, transcripts, reviews, the diff, the images) when it needs to, so that it does not decide on a summary alone.
16. As the human, I want the Orchestrator to be unable to change anything in the worktree, so that judging never edits the work it judges.
17. As the human, I want the Orchestrator to answer only through a structured decision that the Gate validates like mine, so that it can do nothing I could not do through the interface.
18. As the human, I want an invalid decision to be sent back to the Orchestrator once, and the Gate handed to me if it is invalid again, so that a confused judge never stalls or corrupts a Run.

### Deciding each Gate

19. As the human, I want the Orchestrator to answer the Griller's questions, taking the Griller's recommended answer when it is logical and my Directives when they apply, so that the grilling moves without me.
20. As the human, I want it to confirm the Griller's summary when no open question remains, so that the conversation ends by itself.
21. As the human, I want a Griller question handed back to me only when it is complex and has no logical recommendation, so that I am never asked what the Orchestrator can settle.
22. As the human, I want the grilling limited to 6 delegated turns, then the Griller told to conclude with its best summary, so that two Agents do not question each other forever.
23. As the human, I want the Orchestrator to approve the spec, or reject it with Feedback so the Spec Writer redoes it, so that the spec is held to my Directives.
24. As the human, I want it to judge each pending Asset by looking at the image against its request and the Art Direction, approving or rejecting each with its own Feedback, so that the art Iteration works without me.
25. As the human, I want it to settle a Consolidator disagreement by choosing a side, with its reasoning, so that two reviewers do not block a Run.
26. As the human, I want it to approve the final Gate on the Checks, the Reviews and the Review Brief, or reject with Feedback so the Developer redoes the work, so that a Run reaches a pull request without me.
27. As the human, I want it to answer an Escalation by retrying the failed Step or going back to an earlier one, each with Feedback, so that a stuck Run can recover by itself.
27a. As the human, I want the Orchestrator to compare the list of files the change touches against the scope constraints in my Directives at a final Gate and at a Consolidator disagreement Gate, and to reject with Feedback naming the file and the Directive it breaks (or hand back when the Review Brief convincingly justifies the deviation), so that a change that violates my declared scope is never silently approved.
28. As the human, I want it never to abandon a Run, so that closing a pull request and deleting a branch always stays my decision.
29. As the human, I want it to hand the Gate to me, with its recommendation, when it thinks the Run should be abandoned, so that I decide with its advice.

### Limits and Hand-back

30. As the human, I want at most 3 delegated rejections per Gate (counted per Workflow Step), so that a judge that rejects in a loop cannot burn the Quota.
31. As the human, I want the Gate to open for me with the whole history of delegated rejections once a cap is reached, so that I see why the loop did not converge.
32. As the human, I want a Handed-back Gate to open exactly like a normal Gate, so that I answer it the way I always did.
33. As the human, I want Autopilot to stay on for the later Gates after a Hand-back, so that one question does not end the autonomy.
34. As the human, I want a Hand-back to carry the reason (no logical recommendation, cap reached, decision invalid, Orchestrator failed, abandon suggested) and the Orchestrator's recommendation, so that I understand why I am asked.
35. As the human, I want a failing Orchestrator (crash, timeout, unreadable output) to give the Gate back to me rather than open one more Escalation, so that an Escalation always means the work failed, not the judge.
36. As the human, I want a Quota-exhausted Orchestrator to pause the Run and resume it after the reset, as for any Agent, so that nothing fails for a temporary reason.
37. As the human, I want a Run waiting on a delegated Gate to get its decision again after a Forgequor restart, so that no Run stays stuck waiting for a judge that no longer exists.

### Staying informed and in control

38. As the human, I want every Delegated Decision recorded with its Gate, its choice, its Feedback and its reasoning, signed "Orchestrator", so that I can audit what happened.
39. As the human, I want the Run detail to show those decisions in the Gate history with a clear mark that the Orchestrator made them, so that I never mistake them for mine.
40. As the human, I want each Orchestrator call to be recorded with its Runner, model and effort like any other attempt, so that I can see what the judge cost.
41. As the human, I want a Take over button on a Run on Autopilot, so that I can stop delegating at any time.
42. As the human, I want Take over to leave the open Gate waiting for me and to cancel a decision in progress, so that I decide it myself without a race.
43. As the human, I want Take over to be one way, so that a Run is clearly mine or the Orchestrator's at any moment.
44. As the human, I want a decision I make myself on a delegated Gate to win over one the Orchestrator was still working on, so that my answer is never overwritten.
45. As the human, I want the Runs list to show an Autopilot badge, so that I know which Runs I am not supervising.
46. As the human, I want no notification for a delegated Gate, so that Autopilot does not disturb me.
47. As the human, I want a notification when a Gate is handed back to me, when an Escalation is handed back, and when a Run on Autopilot becomes Approved and waits for my merge, so that I am called exactly when I am needed.
48. As the human, I want the final pull request to wait for my merge whatever its Base branch, so that nothing reaches my branches without me.

### Base branch

49. As the human, I want New Run to offer a Base branch, defaulting to the Project's default branch, so that a Run can build on an integration branch.
50. As the human, I want the Run's worktree to start from that branch, so that the work begins from the code I chose.
51. As the human, I want the Run's pull request to target that branch, so that it merges where I intended.
52. As the human, I want the Reviewers and the Consolidator to compare the Run against that branch, so that they review only the Run's own changes.
53. As the human, I want a Base branch that does not exist on the remote to be refused at launch with a clear message, so that nothing starts on a missing branch.
54. As the human, I want the launch checks (existing files, references, Project Workflows) to read that branch, freshly fetched, so that what is validated is what the Run starts from.
55. As the human, I want the Run detail and the Runs list to show the Base branch when it is not the default one, so that I know where each pull request goes.

### Existing behaviour stays true

56. As the human, I want a Run launched without Autopilot to behave exactly as today, so that nothing changes for the way I work now.
57. As the human, I want Runs created before this feature to keep running, with no Autopilot and the default branch as their base, so that upgrading breaks nothing.

## Implementation Decisions

### Vocabulary and decision

- New glossary terms: **Autopilot**, **Orchestrator**, **Delegated Decision**, **Hand-back**, **Directives**, **Base branch**. **Gate** is redefined as a Step where the Run waits for the human, or, on Autopilot, for the Orchestrator. No "Protected Branch" concept: the final pull request is always merged by the human.
- ADR 0009 records that a Gate's decision can come from an Agent. ADR 0007 stands: Gate kinds stay coded; what changes is who may answer them, a property of the Run, not of the Workflow.

### The Orchestrator Seat

- A ninth Seat, `orchestrator`, in the same machinery as the others: Runner, model and effort from environment, then Team, then default; frozen per Run with the other Seats; shown on the Team page and in New Run's Seats section; its environment variables derived from the same naming rule.
- Defaults: Claude, an Opus-class model, effort `high`. The exact model identifier is decided where Seat defaults are set, not in this spec.
- The Orchestrator is invoked through the Runner interface like any Agent, read-only, with the Run's worktree as its working directory so it can read the code, the Run Notes and the images. Read-only is enforced as for Reviewers: Forgequor snapshots the worktree before and after each call, and a change outside the Run Notes fails the call (a Hand-back, not an Escalation).
- One session per Run: the session id is stored with the Run and resumed at each decision, as the Griller's is. If the Runner lost the session, a new one is started and seeded with the Run's Delegated Decisions and the Directives.
- Each call is recorded as an attempt with its Runner, model and effort, shown with the other attempts.

### Frozen Run settings

- A Run gains an Autopilot configuration, written at launch and never changed except by Take over: enabled flag, Directives, Gate kinds kept human, cap per Gate rejection (default 3), cap of conversation turns (default 6), plus the session id. A Run gains a Base branch (null means the Project's default branch).
- `POST /api/runs` accepts `autopilot` (flag, Directives, kept-human kinds, caps) and `baseBranch`, validated at the same place as the Seat overrides: unknown Gate kind, non-positive cap, missing Base branch are refused with 400.
- The Orchestrator Seat can be overridden in `seats` like any other.

### Deciding a Gate

- When a Gate opens on an Autopilot Run and its kind is not kept human, Forgequor starts a decision. Starting from a freshly opened Gate and from a restart is the same path: on startup, every Waiting Run on Autopilot whose open Gate was neither handed back nor kept human gets its decision again.
- The Orchestrator receives: the Gate kind, its reason and evidence, the choices it offers, the Directives, the cap counters, and where the Run's material lives. Per kind it also receives what a human reads there: the conversation so far and the Griller's recommended answers (conversation), the rendered spec (spec), the Assets with their requests and Art Direction (asset), the Reviews and the Consolidator's recommendation (review), the Review Brief, the Checks and the Reviews (final), the failure and the earlier done Steps (escalation).
- It answers with one structured decision: the action, the Feedback or message or per-Asset verdicts the action needs, a reasoning, or a Hand-back with its reason and recommendation. The answer is parsed with a strict format and one retry with the problem stated, as the Reviews are; a second invalid answer is a Hand-back.
- The decision then goes through the same Gate decide path as a human's, so the Gate kind module validates it (required Feedback, complete verdict set, offered action). Abandon is never accepted from the Orchestrator: it is not offered in its choices, and a Gate that refuses is a Hand-back.
- Per kind: conversation takes `answer` or `confirm` (confirm only on a summary); spec and final take approve or reject; asset takes a verdict for every pending Asset; review takes the same choices a human has there, minus abandon; escalation takes retry or go back.
- Conversation turn cap: after 6 delegated answers, the next message to the Griller tells it to conclude with its best summary and the Orchestrator confirms it or hands back.
- Rejection cap: delegated rejections are counted per Workflow Step that opened the Gate, per Run; an Escalation's retries and go-backs count against the Step that failed. When the next rejection would pass the cap, the Gate is handed back with the history.
- A decision made by the human, or a Take over, while the Orchestrator works wins: the call is cancelled, and a late answer is discarded because the Gate is already decided or Autopilot is off.

### Hand-back

- A Handed-back Gate records its reason and the Orchestrator's recommendation and stays open for the human, who answers it normally. It is never decided by the Orchestrator afterwards. Autopilot stays on for later Gates, and a Gate kind kept human is simply never delegated.
- Reasons: no logical recommendation on a complex question, cap reached, invalid decision, Orchestrator failure or timeout, abandon suggested.
- An Orchestrator failure, timeout or invalid answer never opens an Escalation.
- A Quota-exhausted Orchestrator pauses the Run with the reset time, like a Step, and the decision restarts after the reset.

### Records and API

- A Gate records who decided (human or Orchestrator), the reasoning, and, for a Handed-back Gate, the Hand-back reason and recommendation. Existing decisions read as human. The Run detail returns these with each Gate and the Orchestrator's attempts.
- A route takes over a Run (Autopilot off, in-flight decision cancelled); it answers 404 for an unknown Run and 409 for a Run not on Autopilot or already ended.
- The Run and its list entry expose the Autopilot state and the Base branch.

### Notifications

- The notification for a Gate opening is held back when the Gate is delegated and sent when it is handed back, as are Escalations. A Run on Autopilot that becomes Approved sends one notification that it waits for the merge. Quota pause and pull-request notifications are unchanged.

### Web

- New Run: Autopilot toggle revealing Directives, the Gate kinds kept human, the caps (folded under "Advanced"), a preview showing which Gates are delegated, and the Base branch select (branches read from the remote, default first). The Orchestrator appears in the Seats section.
- Run detail: Delegated Decisions in the Gate history with an Orchestrator mark and reasoning; Hand-back reason on an open Gate; Take over next to Abandon while Autopilot is on; Base branch beside the pull request link when not the default.
- Runs list: Autopilot badge. Team page: the Orchestrator Seat.

### Base branch

- The Run's worktree is created from the freshly fetched Base branch; the pull request targets it; Reviewers and Consolidator diff against it; launch checks read it, not the default branch. Without a Base branch, everything behaves as today.
- The Base branch must exist on the remote. It is independent of Autopilot and ships first.

## Testing Decisions

- A good test drives the Forge interface (`createForge`) on the real PostgreSQL with temporary repositories, the fake code host and the fake Runner, and asserts what the human could see: Gate states, who decided, Run states, what the Agents were given. It does not assert the Orchestrator's prompt wording or internal call order.
- The fake Runner gains an Orchestrator script: decisions replayed per Gate, invalid answers, a failure, a Quota exhaustion, a lost session, a late answer. The existing Gate kind unit tests (no database) gain cases for decisions coming from the Orchestrator and for abandon being refused.
- Forge tests, one per behaviour: a `bugfix` Run on Autopilot reaches Approved with no human decision; a `feature` Run goes through grilling, spec, Assets and final; Directives reach the Orchestrator; a kept-human kind stays open; each Hand-back reason; rejection and turn caps; Take over with a decision in flight; a human decision beating a late one; restart re-asking a pending decision; Quota pause and resume; no notification on a delegated Gate and one on Hand-back and on Approved; the Orchestrator never changes the worktree.
- Base branch: a Run on a non-default branch starts from it, opens its pull request against it, is reviewed against it, and a missing branch is refused; existing Runs unchanged.
- HTTP route tests for request shape and error codes only: `POST /api/runs` with `autopilot` and `baseBranch`, the Take over route, the Orchestrator Seat on `/api/team`.
- Web logic (launch form state, Gate preview, badge) in tested modules, checked in a browser at 1440 px.
- Acceptance (BA): one opt-in scenario launches a `bugfix` Run on Autopilot against the sandbox repository with the real Opus Orchestrator, up to Approved; the BA harness's seat list gains the Orchestrator. The final proof is a small Forgequor roadmap item run on Autopilot, as M2 was.
- Prior art: `tests/forge/runs.test.ts` and the Gate kind tests for the shape; the Consolidator tests for strict parsing with one retry; the conversation tests for session resume and loss.

## Out of Scope

- Choosing and launching Runs by itself (the Conductor Agent stays in the icebox).
- Running the real app to check acceptance criteria (the Verifier Agent stays in the icebox).
- Merging the final pull request, with or without conditions.
- Several worktrees for parallel implementations merged inside a Run, with their merges decided by the Orchestrator: icebox, to reconsider later.
- Abandoning a Run by Autopilot.
- Turning Autopilot back on during a Run, or changing Directives, caps or kept-human kinds after launch.
- An Autopilot default per Project or per Workflow.
- Child Runs and Competing Runs.
- Changing any Workflow, Step type or the work of any other Agent.

## Further Notes

- Roadmap items: `ap-01` Base branch; `ap-02` Orchestrator Seat, flag, Delegated Decisions and the final Gate (an autonomous `bugfix`); `ap-03` Escalations and Hand-backs; `ap-04` Take over; `ap-05` Conversation and Spec Gates; `ap-06` Asset Gate and Consolidator disagreement; `ap-07` BA scenario, README and a dogfooding Run. Each Gate kind brings its own caps with its ticket. `seat-effort` (merged) is a prerequisite.
- Two points this spec decides without the grilling having said so: the rejection cap is counted per Workflow Step per Run, and Project Workflows and launch checks read the Base branch, since that is what the Run starts from (as in `m2-10`). Say so if either is wrong.
- A weakness to keep in mind: the Orchestrator judges work from the same model family as most Agents it judges, and no Verifier checks the real app. The human's merge remains the safety net, which is why it stays.
