# Roadmap

Format and rules: `docs/agents/issue-tracker.md`. Vocabulary: `GLOSSARY.md`. Decisions: `docs/adr/`.

Milestones are specified one at a time with `/to-spec`, then split into items with `/to-tickets`.

## Now

Nothing in progress.

## Next

### Polish: Dogfood export of 2026-12-02

From Dogfood Notes #12 to #23 (`docs/dogfood/export_forgequor_2026-12-02_093331.md`, triaged 2026-12-02), all written on Run #23 (Yet-Another-Platformer, fire bar): two Architect Escalations, a Checks Escalation, an Asset Gate rejection and six Review rounds. Run #23 is kept waiting at its final Gate as the example to check these items on (`/runs/23`). The converging Review (Note #19) has its own spec below.

- [x] `pol-11` **An attempt says how it really ended, under its own number**: a retried Step's next attempt is numbered after the last one, and an attempt whose work Forgequor did not keep reads as refused, not succeeded.
  - Spec: none; Dogfood Notes #14 and #15 (status part)
  - Blocked by: none
  - Acceptance: retrying an Escalation (or going back) starts the next attempt number of that Step in the Iteration, never the one already recorded (Run #23's Architect showed "Iteration 1 · attempt 1" three times); an attempt whose Runner succeeded but whose work Forgequor put back (files it may not change) or sent back as invalid input is recorded and shown as refused, with that reason, instead of succeeded; an attempt whose work was kept stays succeeded even when a later Review asks for changes; existing attempts keep their recorded numbers and status; Forge tests (Retry after an Escalation numbers the next attempt, forbidden files and invalid input give a refused attempt with its reason), front logic tested.
  - Also refused: a Reviewer or Consolidator try whose Review had no usable verdict (asked again within the same attempt), and every attempt of a read-only Step that changed files outside the Run Notes. Not refused: an Artist attempt sent back by the Asset Checks (its versions already show the failures).
- [x] `pol-12` **One tab per attempt, the latest first**: a Step's Output shows each attempt in its own tab instead of one long list.
  - Spec: none; Dogfood Notes #15 and #21
  - Blocked by: `pol-11`
  - Acceptance: in the Run detail, the Output of every Step with attempts (Architect, Developer, Reviewers, Consolidator, Artist, Griller...) is a row of tabs, one per attempt across the Iterations, labelled with Iteration and attempt and its status, the latest first and selected; the running attempt's tab holds its live events; each tab shows that attempt's output, why it was refused or sent back when it was (the Escalation's reason and evidence, the failed Check, or the Review that asked for changes), and the Feedback the human or the Orchestrator gave at the Gate that followed; a duo Review groups Reviewer A, Reviewer B and the Consolidator of one round in one tab; front logic tested (order, grouping, reasons and Feedback matched to their attempt), checked in a browser on Run #23.
- [x] `pol-13` **The Run's Steps read like "What will happen"**: the Step rail lists the Workflow as the New Run screen previews it, with the Gates standing out, the live state of each Step and the count of each loop.
  - Spec: none; Dogfood Notes #17 and #18
  - Blocked by: none
  - Acceptance: the Run detail's Step rail shows one line per Step of the frozen Workflow in its order, with who does it (Runner, "you", or both) and "if Assets" for conditional ones, in the style of "What will happen"; the Steps that wait for the human (Gates, Conversations) stand out as they do there; each line carries its live state (done, in progress, waiting for you, waiting, skipped, failed); a Step with `on_reject` shows its loop and how many times it went round against its limit in the current budget ("Review → Developer 2 / 3"), so the human sees how close the next Escalation is; front logic tested (lines, Gates, loop counts on Run #23's data), checked in a browser.
  - Not done here: drawing the Workflow as a graph with its arrows (Note #18 asked for a graph; the counts come first).
- [x] `pol-14` **The Artist Step says where each Asset stands, and keeps its previews**: no "waiting for you" before the Asset Gate opens, and the Assets stay visible after it.
  - Spec: none; Dogfood Notes #16 and #22
  - Blocked by: none
  - Acceptance: while the Artist works, an Asset already drawn reads as drawn (not "waiting for you"), the one being drawn as in progress, the others as waiting for the Artist, and the Step itself as in progress; "waiting for you" appears only once the Asset Gate is open; coming back to the Artist Step after the Asset Gate still shows every Asset's image and its versions, as the Asset Gate does; front logic tested, checked in a browser on Run #23.
- [x] `pol-15` **A Conversation shows each answer once**: the human's answers to the Griller no longer appear both in their reply and inside the Griller's next message.
  - Spec: none; Dogfood Note #12
  - Blocked by: none
  - Acceptance: the cause is found first (Run #23's grilling is the example: what the Griller's turn holds, what the reply block shows); each answer of the human shows once, in the Conversation's thread, in order with the Griller's questions; the Griller's own text is shown unchanged when it quotes an answer on purpose; a test reproduces the duplicate before the fix (front logic or Forge, wherever the cause is), checked in a browser.
- [x] `pol-16` **The Architect writes in the Project's decisions folder, and never rewrites a decision**: the ADRs land where the Project keeps them, and an accepted one is superseded, not edited.
  - Spec: none; Dogfood Note #13
  - Blocked by: none
  - Acceptance: a Project sets its decisions folder on the Projects screen (default `docs/adr/`; Yet-Another-Platformer uses `docs/decisions/`), saved with the API like the art settings (400 for a path outside the repository); the Architect's instructions name that folder and its may-change rule follows it; inside it the Architect may add new records and edit the folder's index file, but a change to an existing record is put back and escalates like any forbidden change; its instructions say never to amend an accepted decision: write a new one that supersedes it, reference the old one, and say in the plan that the old one's status is to be changed by the human after the merge; `ForgeQuor_must_have.md` documents the setting; Forge tests (a record added in the Project's folder is committed, an edited existing record is put back and escalates, the index may change), route tests, front logic tested, checked in a browser.
- [x] `pol-17` **Try the Run in my own checkout**: a Gate on a Run with code shows the commands that put the Project's own checkout on the Run's work and back, ready to copy.
  - Spec: none; Dogfood Note #20
  - Blocked by: none
  - Acceptance: the final Gate (and any Gate of a Run that has commits) shows a "Try it in your checkout" block with two copy-ready commands for the Project's local folder: one that stops when the checkout has uncommitted changes and otherwise switches it, detached, to the Run's branch (which Git refuses to check out as a branch while the Run's worktree holds it), and one that throws away what the editor re-saved and goes back to the branch it was on; a short line says why (a game engine opens the usual project, no new import); front logic tested (commands built from the Project folder and the Run's branch), checked in a browser.
  - Not done here: a button or a `forgequor try` command that runs them (Icebox).
- [x] `pol-18` **A loop counts its send backs, not its passes**: a Step's `max_attempts` caps the times it sent the work back since the last fresh budget.
  - Spec: none; seen on Run #23 (the Checks passed while the Review sent the Developer back, then escalated on their first failure), shown by `pol-13`'s loop counts
  - Blocked by: `pol-13`
  - Acceptance: a Step that passes while a later Step sends the Run back keeps its budget; only its own rejections count, and a retry or go back starts them from zero; the Escalation's "after N attempts" counts those rejections; the Run detail's loop count is the same number; Runs in flight start from no send back; Forge test (Checks that passed twice then fail once loop back instead of escalating).

### Converging Review

A Review round after the first does not know what the previous round said: each Reviewer reads the whole change afresh, so Run #23 needed six rounds, each finding defects that were already there before. Spec: `docs/specs/converging-review.md` (Dogfood Note #19).

- [x] `cr-01` **A follow-up round starts from the previous one**: from the second round of a Review in an Iteration, the Reviewers and the Consolidator check the previous round's findings and review in full what changed since, instead of reading the whole change afresh.
  - Spec: `docs/specs/converging-review.md`
  - Blocked by: none
  - Acceptance: each Review records the commit it read (a nullable column; older Reviews have none); a follow-up round's prompt gives the previous round's final Review (the Consolidator's, or the only Reviewer's in solo), its commit and the command to see what changed since; its instructions say to first give each earlier finding's status (fixed, not fixed, fixed but broke something) after checking the code, then review the change since that commit in full; the first round of each Iteration, and the first after a human Feedback on a review Gate, stays a full Review; a Run whose Reviews have no recorded commit reviews as today; solo and duo alike; Forge tests (a follow-up round's prompt names the previous Review and its commit, the first round's does not, a new Iteration starts with a full round, a Run with no recorded commit is unchanged).
- [x] `cr-02` **What blocks in a follow-up round**: in code the previous round already read, only a real defect sends the Developer back; other remarks are listed apart as Non-blocking.
  - Spec: `docs/specs/converging-review.md`
  - Blocked by: `cr-01`
  - Acceptance: one definition of blocking, shared by the Reviewer and the Consolidator instructions (a confirmed behaviour contradicting the spec, the summary or the human's Feedback; a crash or a bug on a normal path; a test that leaves its sandbox; an earlier finding still not fixed), which the Project's guides do not override in a follow-up round; two optional Review sections, `Earlier findings:` and `Non-blocking:`, read as plain text in the body; "changes requested" only when Findings holds a blocking item; a Consolidator disagreement works as today; Forge tests (a follow-up round with only Non-blocking remarks and a pass verdict ends the loop; one with an earlier finding not fixed sends the Developer back with it); checked in a browser (a round's tab shows which earlier findings it closed).
- [ ] `cr-03` **Non-blocking remarks at the final Gate**: the human finds every remark left for later in one place, without opening each round.
  - Spec: `docs/specs/converging-review.md`
  - Blocked by: `cr-02`
  - Acceptance: the Review Brief comment Forgequor posts on the pull request has a "Left for later" section gathering the Non-blocking remarks of every round of the last Iteration, deduplicated by the Consolidator's latest Review; the final Gate's evidence links to it; no section when there are none; Forge tests on what publish posts.

### Consumption per Step

The human sees the Claude Quota fall but not what used it; measuring it meant reading raw Step logs (Runs 13 to 25), and an attempt killed by the timeout left no figure at all. Spec: `docs/specs/step-consumption.md`.

- [x] `sc-01` **Each attempt shows its Consumption**: every Step attempt, the Orchestrator's included, records the tokens it used and its cost, and the Run detail shows them with a total per Runner.
  - Spec: `docs/specs/step-consumption.md`
  - Blocked by: none
  - Acceptance: a migration adds the four token counts (input, output, cache write, cache read), the cost and a partial flag to Step attempts; the Claude Runner reads them from the `result` line, or for an attempt with none sums its `assistant` lines once per message id, partial and without a cost; the Codex Runner sums its `turn.completed` usage with cached input counted as cache read, without a cost; every finished attempt stores it whatever its status; attempts recorded before get theirs once from their stored logs at startup; the Run detail shows one line per attempt and the Run's total per Runner (summed by the front from the attempts), saying when it includes partial attempts; an attempt with nothing to count shows nothing; Runner tests (result line, killed run, Codex cached input), Forge test (a failed attempt stores its Consumption, shown in the Run detail), backfill test (runs once), front logic tested, checked in a browser.

### One Orchestrator session per Gate

The Orchestrator resumes one session for the whole Run, so each decision rewrites the growing history to the cache: about 0.66 $ per decision on Runs 13 to 25, on Opus. Spec: `docs/specs/orchestrator-session-per-gate.md`, decision in ADR 0010.

- [x] `osg-01` **Each Gate starts a fresh Orchestrator session, on Sonnet by default**: the Orchestrator decides each Gate from a self-contained briefing that lists its earlier decisions in the Run.
  - Spec: `docs/specs/orchestrator-session-per-gate.md`
  - Blocked by: `sc-01` (to measure the change)
  - Acceptance: each Gate starts a fresh session; its briefing lists the Orchestrator's earlier decisions of the Run (Gate kind, Step, decision, Feedback, reasoning cut to about 500 characters), or says none yet; the retry after an invalid answer resumes that Gate's session, and a lost one there starts fresh with the same briefing; the "session lost" seed path and the Run's stored session are removed (migration), and Runs on Autopilot carry on at their next Gate; the Orchestrator Seat defaults to Sonnet, effort high, saved Seat settings kept; the glossary's Orchestrator entry updated; Forge tests (two Gates, two fresh sessions, the second listing the first decision; invalid-answer retry resumes; default Seat).

### Autopilot

A Run launched on Autopilot has an Orchestrator (a Seat, Claude Opus by default, one session per Run) answer its Gates with traced Delegated Decisions, Directives given at launch, caps, Hand-backs and a Take over button; the final pull request is always merged by the human. Also a Base branch in New Run. Source: the human's wish to run complete Workflows unattended (grilled 2026-11-28). Spec: `docs/specs/autopilot.md`. ADR 0009.

- [x] `ap-01` **Base branch**: the human picks the branch a Run starts from and whose pull request it targets, instead of always the default branch.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: none
  - Acceptance: New Run offers a Base branch select (branches read from the remote, the Project's default first and preselected); `POST /api/runs` accepts `baseBranch` (400 when it does not exist on the remote, with a clear message); the Run stores it (schema change; null means the default branch, so existing Runs are unchanged); the worktree is created from the freshly fetched Base branch; the pull request targets it; Reviewers and Consolidator compare against it; launch checks (existing files, references, Project Workflows) read it, freshly fetched; the Run detail and the Runs list show it when it is not the default; Forge tests with a bare remote having a second branch (start, pull request base, review diff, missing branch refused, Run without it unchanged), route tests (400), front logic tested, checked in a browser.
- [x] `ap-02` **A `bugfix` Run on Autopilot reaches Approved alone**: the human launches a `bugfix` Run with the Autopilot flag and comes back to a Run waiting only for their merge.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: none
  - Acceptance: a ninth Seat `orchestrator` (Claude, Opus-class, effort `high`) set like the others (environment, Team page, New Run's Seats section, frozen with the Run); `POST /api/runs` accepts `autopilot` (flag, Directives, Gate kinds kept human, caps) validated with 400, stored and frozen with the Run (schema change); New Run has the Autopilot toggle with Directives, kept-human Gate kinds, caps under "Advanced" and a preview of which Gates are delegated; when a Gate opens on an Autopilot Run and its kind is not kept human, the Orchestrator decides it: read-only (a change outside the Run Notes fails the call), one session per Run resumed at each decision (a lost session restarts seeded with the Run's Delegated Decisions and the Directives), given the Directives, the Gate's evidence and where the Run's material lives; its answer is a strict structured decision (action, Feedback, reasoning) with one retry when invalid, validated by the Gate like a human's, abandon never offered; this ticket delegates the final Gate (approve, or reject with Feedback up to 3 delegated rejections per Gate Step); a Gate records who decided and the reasoning (schema change, older decisions read as human) and the Run detail shows Delegated Decisions with an Orchestrator mark, plus each Orchestrator call as an attempt with its Runner, model and effort; the Runs list shows an Autopilot badge; no notification for a delegated Gate, one when an Autopilot Run becomes Approved; Forge tests with a scripted Orchestrator Runner (a `bugfix` Run reaches Approved with no human decision, Directives and kept-human kinds respected, rejection loop and cap, invalid then valid answer, worktree untouched), Gate kind tests, route tests, BA harness seat list updated, checked in a browser.
- [x] `ap-03` **Escalations and Hand-backs**: an Autopilot Run recovers from failures by itself and gives a Gate back to the human whenever the Orchestrator should not decide.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: `ap-02`
  - Acceptance: the Orchestrator answers an Escalation by retry (with optional Feedback) or go back to an earlier done Step (with Feedback), never abandon, counted per failed Step against the cap of 3; a Hand-back leaves the Gate open exactly like a normal one, records its reason (cap reached, decision invalid twice, Orchestrator failure or timeout, abandon suggested) and the Orchestrator's recommendation, never decides it afterwards and keeps Autopilot on for later Gates; an Orchestrator crash, timeout or unreadable answer never opens an Escalation; a Quota-exhausted Orchestrator pauses the Run with the reset time and decides again after it; at startup every Waiting Autopilot Run whose open Gate was neither handed back nor kept human gets its decision again; a Handed-back Gate and an Escalation handed back send a notification; the Run detail shows the Hand-back reason and recommendation on the open Gate; Forge tests with a scripted Orchestrator (each Hand-back reason, Escalation retry and go back, abandon refused, Quota pause and resume, restart re-asking).
- [x] `ap-04` **Take over**: the human stops the Orchestrator at any moment and finishes the Run themself.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: `ap-02`
  - Acceptance: a route takes over a Run (404 unknown Run, 409 when it is not on Autopilot or has ended), and a Take over button sits next to Abandon while Autopilot is on; it turns Autopilot off for the rest of the Run, one way, cancels a decision in progress and leaves the open Gate waiting for the human, with the notification a normal Gate would send; a human decision on a delegated Gate wins over one the Orchestrator was still working on, whose late answer is discarded; Forge tests (Take over mid-decision, human decision racing a late answer, later Gates open for the human), route tests, checked in a browser.
- [x] `ap-05` **Conversation and Spec Gates on Autopilot**: a `feature` Run goes from a subject to code with the Orchestrator answering the Griller and judging the spec.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: `ap-03`
  - Acceptance: the Orchestrator answers each Griller round, taking the Griller's recommended answer when logical and the Directives when they apply, and confirms the summary when no open question remains; a question that is complex and has no logical recommendation is handed back, and only then; after 6 delegated turns (configurable) the Griller is told to conclude with its best summary, which the Orchestrator confirms or hands back; the Spec Gate is approved or rejected with Feedback so the Spec Writer redoes it, up to 3 delegated rejections; the transcript shows who answered each turn; Forge tests with a scripted Orchestrator and the fake Griller (full `feature` Run to the pull request on Autopilot, Directives reaching the answers, forced summary at the cap, complex question handed back).
- [x] `ap-06` **Asset Gate and Consolidator disagreement on Autopilot**: art and review disagreements no longer wait for the human.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: `ap-03`
  - Acceptance: at the Asset Gate the Orchestrator looks at every pending Asset next to its request, Art Direction and Checks and gives a verdict for each (approve, or reject with its own Feedback), the full set at once, up to 3 delegated Iterations; at a Consolidator disagreement Gate it chooses a side with its reasoning, never abandon; the same Hand-back rules apply; the Orchestrator is given the images and the replaced Asset where there is one; Forge tests with a scripted Orchestrator (an `assets` Run to Approved, a partial verdict set refused and re-asked, a rejected Asset redone, a disagreement settled), Gate kind tests.
- [x] `ap-07` **Autopilot checked against real services**: the feature is shown working against the sandbox, and documented.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: `ap-05`, `ap-06`
  - Acceptance: an opt-in BA scenario (`tests/acceptance/autopilot.ba.ts`, `BA_AUTOPILOT=1`) launches a `bugfix` Run on Autopilot against the sandbox repository with the real Opus Orchestrator and reaches Approved with no human decision, with its Delegated Decisions readable in the Run detail; the BA README lists it; the README documents Autopilot (flag, Directives, kept-human Gates, caps, Take over, Base branch, what stays human).
  - Not done here: the dogfooding Run, split off as `ap-08` (the human launches it).
- [x] `ap-08` **Autopilot on Forgequor itself**: a small Forgequor roadmap item is run on Autopilot and its pull request merged by the human.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: `ap-07`
  - Acceptance: a small Forgequor roadmap item is run on Autopilot, its pull request merged by the human, with a short note of what the Orchestrator got wrong or asked for.
  - Done as: six Runs on Autopilot reached a merged pull request (Runs #9, #11, #12, #13, #16, #18, 2026-11-28 to 2026-11-30: PRs #78, #82, #83, #85, #84, #87); four more were abandoned by the human (#14, #15, #17, #19).
  - What the Orchestrator got right: it approved #11, #12, #16 and #18 at the first final Gate, checking the diff against the Directives rather than the Review Brief alone; on #13 it led the grilling by itself (it overruled one of the Griller's questions and settled a design choice), approved the spec, and turned an Escalation into a retry naming two CLAUDE.md slips (ap-10 left unticked, a 96-character commit subject).
  - What it got wrong or asked for: on #9 it approved a test that reached github.com, which became Dogfood Note #6 and `ap-09`; on #13 it approved the Griller's drafts "on intent" without having seen them, where handing back would have been right; on #14 it retried twice the same Escalation (the Griller editing ROADMAP.md outside its scope) before handing back with no recommendation, and the human abandoned the Run; `ap-11` then shipped through #18.
- [x] `ap-09` **Tests that leave their sandbox are caught before the final Gate**: a test reaching the network, the real clock or the disk outside a temporary folder is flagged by the Reviewers and blocks the Orchestrator's approval.
  - Spec: `docs/specs/autopilot.md`; Dogfood Note #6
  - Blocked by: none
  - Acceptance: the Reviewers' instructions and the Orchestrator's final Gate instructions name the criterion explicitly (a unit test must not open a network connection, wait on real time, or write outside a temporary folder; a test that only passes because a remote is missing counts); the Orchestrator rejects with Feedback naming the test when the review evidence shows one, or hands back when unsure; a scripted Orchestrator test where the evidence holds such a test ends in a rejection; the case of Run #9 (a real `git ls-remote` over SSH in `tests/forge/workspace.test.ts`, fixed by hand in #78) is the reference example. A Check that runs the suite with no network is the stronger option, kept in the Icebox with the Verifier Agent.
  - Done as: one rule text (`SANDBOXED_TESTS_RULE`, which also says what stays allowed: a local bare remote, a temporary repository, the test database, a bounded poll, opt-in smoke tests) in the Reviewers' instructions, where such a test is a finding that requests changes, in the Consolidator's, which never drops it as a preference, and in every final Gate briefing of the Orchestrator, Directives or not; Forge tests read both and run a scripted Orchestrator that rejects by name when the Review shows the Run #9 test.
- [x] `ap-10` **The Orchestrator holds the change to the Directives' scope**: a change that falls outside the scope the human declared in the Directives is caught by the Orchestrator at the final Gate rather than approved silently.
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: none
  - Acceptance: At `final` and `review` Gates with non-empty Directives, the Orchestrator's brief lists the files the change touches (from `git diff --name-only` against the Run's base, computed read-only) and instructs the Orchestrator to compare them against scope constraints and reject with Feedback naming the file and Directive it breaks (or hand back when the Review Brief convincingly justifies it); no-Directives brief is unchanged; Forge tests (file list and scope instruction present, absent without Directives, "(none)" when clean).
- [x] `ap-11` **Pull request titles follow the Project's commit conventions**: the pull request a Run opens carries a Conventional Commit title instead of the Run's title as typed in New Run, so squash-merges onto `main` land with a clean history.
  - Blocked by: none
  - Acceptance: the Developer's standing instructions ask it to write one line to `.forgequor/pr-title.md` (derived from CLAUDE.md, AGENTS.md, CONTRIBUTING.md, recent git log, at most 72 characters); `publishPullRequest` uses that line as the PR title when the file holds exactly one non-empty line of ≤72 chars, falling back to the Run's title otherwise; on a later Iteration whose Developer wrote a new title the existing PR is updated; without a new title it is left alone; the file is deleted at the start of each new Iteration like the Review Brief; `updatePullRequest` added to `CodeHost` and `gh pr edit --title` in `gh.ts`; Forge tests through the public interface with the fake code host (written title used, four fallback cases, later Iteration updates, later Iteration without title leaves alone).
- [x] `ap-12` **The Run detail shows when the Orchestrator is deciding**: while the Orchestrator is working on an open Gate, the Run detail and the Runs list say "The Orchestrator is deciding…" instead of "Waiting for you".
  - Spec: `docs/specs/autopilot.md`
  - Blocked by: `ap-02`
  - Acceptance: an open Gate with a running Orchestrator attempt shows "The Orchestrator is deciding…" (with the Autopilot mark) in the header chip, the Gate block and the Step rail; the Runs list "Now" column says the same; the Gate buttons stay available with a note that the human's choice wins; "Waiting for you" sidebar counts are unchanged; derived from existing API data (open Gate + running `orchestrator` attempt on the same Step) in front logic tested with `orchestratorDeciding` and updated `railOf` / `nowOf`; checked in a browser.

### Polish: Dogfood export of 2026-11-29

Small display fixes from Dogfood Notes #4, #5 and #8 (triaged 2026-11-29). `pol-05` and `pol-06` are meant as first Autopilot Runs on Forgequor (`ap-08`).

- [x] `pol-05` **Dogfood Inbox opens on new Notes**: opening the Dogfood Inbox shows the Notes still to triage, not all of them.
  - Spec: none; Dogfood Note #8
  - Blocked by: none
  - Acceptance: the Status filter starts on "new" when the Inbox opens; the human can still pick any status, including all; the empty state for "new" says there is nothing left to triage; the sidebar count is unchanged; front logic tested, checked in a browser.
- [x] `pol-06` **Thinking shows as one line in Live events**: while an Agent thinks, Live events show one "thinking…" line with its token count updated in place, instead of a line per update.
  - Spec: none; Dogfood Note #4
  - Blocked by: none
  - Acceptance: consecutive thinking-token events of a Claude Step (today `other` events summarised `system thinking_tokens`) collapse into one line that updates its count and time; the next text or tool event starts a new line; they no longer push real events out of the capped Live events list; the stored attempt log is unchanged; the grouping lives in a tested front logic module; checked in a browser on a real Step.
- [x] `pol-07` **Agent output shown formatted**: in the Run detail, what an Agent wrote is shown as Markdown or as indented JSON when it is one, and as plain text otherwise.
  - Spec: none; Dogfood Note #5
  - Blocked by: none
  - Acceptance: one detection rule (valid JSON → indented and highlighted, otherwise Markdown, plain text only for terminal output) in a tested front logic module; applied to Step attempt summaries, Reviewers' Remarks, Feedback and Gate evidence that is not already Markdown; Check output and errors stay as plain text; no HTML from an Agent is ever rendered unescaped (the existing Markdown component's rules); checked in a browser on a Run with a spec, a review and a Check.
- [x] `pol-08` **One click on Start Run starts one Run**: a double click or Enter after a click on Start Run no longer starts the same Run two or three times (Runs #14 and #15, then #17 to #19).
  - Spec: none (found while orchestrating, 2026-11-30)
  - Blocked by: none
  - Acceptance: in New Run, from the click until the answer, the Start Run button is disabled and reads "Starting…", and further clicks or Enter send nothing (a tested front logic module); the Forge core answers a launch request identical to an earlier one with that Run instead of creating another, while it is being created and for 10 seconds after (a Run removed since is no answer), the window being a Forge setting; a different request, or the same after 10 seconds, starts its own Run; a refused request is judged again when sent again; Forge tests with a fixed clock; checked in a browser (three clicks and Enter, one request).
- [x] `pol-09` **New Run opens at once**: New Run and the Workflows page show what the Project holds as soon as they open, and catch up with the remote behind the human's back (Dogfood Note #11).
  - Spec: none; Dogfood Note #11
  - Blocked by: `pol-08`
  - Acceptance: the Project's Main branch is a setting (the existing `default_branch` column, no migration; edited on the Projects screen through `PUT /api/projects/:id/default-branch`, checked against the remote), and Forgequor never asks the remote for its default branch again (no `remote set-head`); branches, Workflows and art are read from the clone's `origin/*` refs with no call to the remote (a Base branch never fetched is fetched alone); New Run asks for art and Workflows in parallel, then `POST /api/projects/:id/refresh` asks the remote for its heads (one round trip) and forgets the branches the remote no longer has and fetches the Main and Base branches only when they moved, one at a time per Project and at most once a minute after a good one (a refresh that cannot reach the remote is tried again at the next call, and never fails the page), the page rereading its lists without losing what the human typed; Start Run and the worktree fetch the Base branch only, never every branch; a Base branch name git does not take for one (`git check-ref-format`: a pattern, `..`, a leading `-`) is refused before any fetch, and why a fetch failed is asked of the remote, not read in git's message; a new Project whose remote's default cannot be read gets "main"; Forge tests with the remote cut off, a fixed clock and branch refs checked, route tests, front logic tested; measured in a browser on the BA instance: New Run's lists answered in about 60 ms (branches 18 ms, then Workflows 23 ms and art 32 ms in parallel), the refresh taking 1.6 s behind, against about 11 s before.

- [x] `pol-10` **The Run detail names the model and the effort actually used**: next to an Agent's Runner, the Run detail shows the model the Runner really worked with and the effort, even when the seat left them to the Runner's default (Dogfood Note #9).
  - Spec: none; Dogfood Note #9
  - Blocked by: none
  - Acceptance: when a seat has no model set, the Step attempt records the model the Runner reports (Claude Code's `system init` event carries it, e.g. `claude-sonnet-4-6`; Codex's when its events carry one), never guessed; an attempt whose Runner reported none keeps showing the Runner alone; a seat with no effort shows "default effort" rather than nothing; the Run detail's Seats used list and the Step rail show `runner · model · effort`; the stored attempt log is unchanged; Runner tests on a recorded stream, front logic tested, checked in a browser on a real Step. A good first Autopilot Run on Forgequor (`ap-08`).
  - Done as: a Runner event may carry `used` (model, effort): Claude Code's init line gives the model, Codex's session file (`turn_context`, its stdout names neither) the model and effort; the Agent Step, the conversation Step and the Orchestrator record it on the running attempt as soon as it comes, over the seat's names for them, what it does not say keeping the seat's; the rail shows `runner · model · effort` under the Step's name. Checked on the BA instance: a real bugfix Step with no model set showed `claude · claude-sonnet-4-6 · default effort` while it ran. Codex was tested on a recorded session file only.


### Checks that scale with parallel Runs

Runs #20 and #21 (2026-11-30) were slowed by each other: every Check ran the full `npm test` (about 13 workers each, one shared PostgreSQL) while the other Run's Developer ran the suite too. The suite went from about 92 s alone to 314 s with 45 tests timed out, a false red that sent the Developer of #20 to hunt a bug that did not exist. Runs #17 to #19, launched together, took 1 h 31 each in their Developer Step. Found while orchestrating; no spec.

- [x] `chk-01` **One full suite at a time**: Checks of parallel Runs never run at the same time on the machine, so a red Check always means a real failure.
  - Spec: none (found while orchestrating, 2026-11-30)
  - Blocked by: none
  - Acceptance: Forgequor runs the Checks of one Run at a time, across every Project and Run, in the order the Runs asked (kept in memory: after a restart the Checks Steps that were running ask again); a Run whose Checks wait shows it in the Run detail, its Checks Step reading "Waiting for Run #N's Checks" (not in Live events: a Checks Step has no attempt to carry them); the wait does not count against the Check timeout; a stopped or abandoned Run leaves the line at once without running its Checks, and the turn passes on when the holder's Checks end, fail or are stopped; a Project without Checks never waits; Setup commands are not queued; unit tests of the turns (order, stop while waiting, single release), Forge tests with two Runs of two Projects reaching their Checks together (one after the other, the waiting Run named, an abandon while waiting, an abandon while holding the turn), front logic tested.
- [x] `chk-02` **Quick Checks unless the change is wide**: a Run's Checks Step runs only the tests its change can break, and the whole suite only when the change touches a Wide Path.
  - Spec: none (found while orchestrating, 2026-11-30; the human chose Wide Paths over a full suite before every pull request)
  - Blocked by: none
  - Acceptance: a Project declares Quick Checks and Wide Paths (a file, or a folder and everything under it) on the Projects screen, saved together (`PUT /api/projects/:id/quick-checks`, 400 for a path outside the repository); the Checks Step runs the Quick Checks when the Project has some and the Run's change touches no Wide Path, and the Checks otherwise (the change: what the worktree differs from `origin/<Base branch>`, commits, uncommitted edits and new files, a moved file at both paths; a change git cannot read runs the Checks); every Check gets `FORGEQUOR_BASE_REF` (`origin/<Base branch>`); a Project without Quick Checks behaves as before; the acceptance (BA) suite stays manual; `GLOSSARY.md` gains **Quick Check** and **Wide Path**; the README gives the Forgequor Project's own Quick Checks and Wide Paths; unit tests of the choice, Forge tests (quick for a narrow change with the base given, full for a Wide Path committed, left uncommitted or moved out of, settings kept and tidied), route tests, front logic tested, checked in a browser.
  - Known limit: `--changed` only follows imports, so a file read at run time and not listed as a Wide Path can break a test the Quick Checks skip; nothing runs the full suite on such a change before the merge.
- [x] `chk-03` **The Developer runs the tests it needs**: while it works, the Developer runs the test files its change touches, not the whole suite, which the Checks run for it.
  - Spec: none (found while orchestrating, 2026-11-30)
  - Blocked by: none
  - Acceptance: the Developer's instructions (the `bugfixer` agent of the `bugfix` Workflow included) say to run only the test files the change touches and to leave the whole suite to the Checks, unless the task is about the suite itself; they say that a test that only timed out (in the Developer's own run or in a Check sent back), in code the change does not touch, is run alone once: passing, it is reported in the Review Brief instead of being debugged; timing out again, it is a real failure; the `bugfixer` no longer asks that "nothing that passed before may fail" (which sent it to the whole suite), only the tests around the changed code; the Run #20 log (12 test runs, one of `tests/forge/ tests/http/ tests/web/` in full, then an attempt spent on timeouts) is the reference example; a Forge test reads the instructions given to the Developer.
  - Not done here: checking on a real Run that it runs the whole suite no more (the first Runs after the merge show it); naming the Project's Quick Checks (`chk-02`) in the Developer's prompt, once both are merged.

### Combine

Several Runs (or the human) leave feature branches that each hold one feature, often conflicting in ROADMAP.md and CHANGELOG.md. Merging them one by one into `main` by hand, rebasing each time, is what the human asked for on 2026-11-30 (PRs #84 to #93). Source: Run #21, abandoned when Runs #20 and #21 slowed each other down, redone here.

- [x] `cmb-01` **A combine Workflow squashes several branches into one**: the human picks N existing branches and gets one new branch with one squashed commit per branch on top of the Base branch, then Checks, a Review, a pull request and the final Gate as usual.
  - Spec: none (Run #21's task)
  - Blocked by: `pol-09` (New Run reads branches from the clone)
  - Acceptance: a built-in `combine` Workflow (combine, Checks, review solo by default, publish, final Gate) taking the new `branches` input and the review mode; New Run asks for the branches to combine (from the Project's remote branches, at least 2, in order, reorderable) and an optional new branch name (refused when not a branch name or when it exists on the remote), the Run titled "Combine <branch>, ..." by default; the coded `combine` Step type squash-merges each branch in order into one commit, "<pull request title> (#n)" when the branch has an open pull request (a new `openPullRequestOf` on the code host), else a line the Combiner writes; a conflict goes to the Combiner (Developer seat), one left unresolved opens an Escalation naming the branch and the files with the worktree put back; done branches are read from a `Combined-Branch:` trailer, so a restarted Run goes on; sent back by the Checks, the Review or Feedback at the final Gate, the Step is the Developer's on the combined branch; the pull request's Review Brief lists the combined branches and their pull requests, closing them is left to the human; the Workflows page lists it and the `to-workflow` reference knows the Step type and input; GLOSSARY gains **Combine Run** and **Combiner**; Forge tests with temporary repositories and the fake code host (3 branches give 3 commits with their messages, a conflict resolved by the fake Runner, one left unresolved escalated, the new branch name used, Feedback to the Developer, launch refusals), front logic tested, the branch picker checked in a browser.
  - Not done here: a real combine Run (real Agents, a real pull request on GitHub); the first one is the check of the Combiner, the Escalation and the Review Brief.

### Role Guides

In Run #23 (Yet-Another-Platformer, fire bar, 2026-12-01) no Claude Agent opened the agent file the Project's `CLAUDE.md` assigned to its role; only the Codex Reviewer read its own. The Developer broke the Project's builder rules and the Review took six rounds, finding companion docs and wiring gaps one round at a time (Dogfood Note #19). Found while orchestrating; no spec.

- [x] `rg-01` **Role Guides**: a Project names in `forgequor/roles.yaml` the files each Agent follows, and Forgequor hands them to the Agent with its instructions.
  - Spec: none (found while orchestrating, 2026-12-01)
  - Blocked by: none
  - Acceptance: `forgequor/roles.yaml` maps Agent names (`griller`, `spec-writer`, `architect`, `artist`, `developer`, `bugfixer`, `reviewer-a`, `reviewer-b`, `consolidator`, `combiner`) to one path or a list; the one Agent Step executor reads it from the Run's worktree at each attempt and appends the named files in full, in order, under their paths, after the Agent's own instructions, with the rule that Forgequor's instructions win where they disagree; a guide is read where its path really leads, so a link out of the worktree is refused; no file, or no entry for the Agent, changes nothing; a file that does not parse, is not a mapping, names an unknown Agent, a value that is not a path or a list of paths, a path outside the repository (a link out of it included), or a file missing on the branch opens an Escalation saying why before the attempt starts; `GLOSSARY.md` gains **Role Guide**; `ForgeQuor_must_have.md` documents it; unit tests of the reading, executor tests (guides handed after the instructions, a broken guide escalates without starting the Agent).
  - Not done here: the Orchestrator has no Role Guide; checking on a real Run that the Agents follow their guides (the next Yet-Another-Platformer Run, once the Project ships its roles file).
- [x] `rg-02` **The Developer reviews its own change before handing over**: so the Review finds what the Developer could not, not what it forgot.
  - Spec: none (found while orchestrating, 2026-12-01)
  - Blocked by: `rg-01` (the rule names the Role Guides)
  - Acceptance: the Developer's instructions (the `bugfixer` included) say that before the Review Brief it goes through the task, the spec and the Implementation Plan requirement by requirement and checks each is done and wired in, not only declared; brings every doc the repository asks it to keep (companion docs, indexes, diagrams, decision records) in line with the code; re-reads the repository's rules and its Role Guides against its diff; and fixes what it finds; Run #23's sixth Review (spec §7 answers, docs index, `CONTEXT.md`, diagram arrow, an `ignite` cue never wired) is the reference example; a Forge test reads the instructions given to the Developer.
  - Not done here: later Review rounds checking the previous findings rather than finding new old ones (Dogfood Note #19, to investigate).

### Trackers

The shared skills read the Project's `docs/agents/issue-tracker.md`, with a template for local files and one for Codecks. Personal projects are moving to GitHub Issues, starting with Anvil (a Godot kit for agents), which tracks its work there from its first ticket. Found while orchestrating; no spec.

- [x] `trk-01` **A GitHub Issues tracker template**: a Project tracked in GitHub Issues gets its specs, tickets, blocking, triage and frontier from the shared skills through `gh`.
  - Spec: none (found while orchestrating, 2026-12-21)
  - Blocked by: none
  - Acceptance: `skills/shared/trackers/github-issues.md` maps every operation the shared skills ask for (publish a spec, publish tickets, sub-issue of the parent, blocked by, fetch, comment, claim, resolve, wontfix, frontier, triage labels, wayfinding) to `gh` commands, in the shape of the other templates; a spec is a `docs/specs/<slug>.md` file linked from an issue labelled `spec`, with why; tickets are sub-issues of the spec issue with the native blocked-by relation, a `Blocked by: #n` line and the acceptance criteria as a checklist; resolving closes the issue through `Closes #n` in the pull request; triage uses labels, created by a setup command; the frontier is a query of open, unassigned issues whose blockers are all closed; it says where the repository's owner and name come from and that `gh auth status` must pass; `skills/README.md`, `skills/godot/README.md`, `docs/agents/issue-tracker.md` and `CLAUDE.md` list it.

## Icebox

- Child Runs: a feature Run splitting its spec into one Run per ticket (ADR 0001).
- Parallel implementations (from the Autopilot grilling, 2026-11-28): several worktrees and branches inside one Run (for example three Developers each trying an implementation), merged into the Run's branch without the human's approval (the Orchestrator picks or merges), the final pull request still merged by the human. Needs write Steps in parallel (ADR 0007 allows only read-only ones), a merge Step and conflict handling; overlaps Competing Runs. To reconsider after Autopilot.
- Verifier Agent (M5 candidate, decided in the M3 grilling): a Step that runs the real app and the opt-in smoke tests and checks each acceptance criterion before the final Gate (green unit tests missed m1-03's undecidable Gates). To think through later.
- Conductor Agent (the sprint manager), after M3: reads the roadmap, computes the frontier, spots hidden dependencies and parallel-safe items, proposes the next Runs; advisory first, then driving Child Runs. Touches ADR 0001.
- Runner fallback when a Quota is exhausted.
- Competing Runs: the same Step on two Runners, then pick.
- Codecks sync: import cards, update status.
- Reading the human's GitHub PR comments as Feedback.
- Automatic solo/duo review choice from diff size.
- Visual Workflow editor.
- Containerised or API-key Runners, multi-user studio instance.
- Backend and UI in Docker images (explored and dropped for the `forgequor` command, 2026-11-29). What was learned: a container cannot run the host's CLIs (on macOS, Docker runs a Linux VM), so claude, codex, git, gh and every Check tool must live in the image next to the worktrees; Claude signs in with a `claude setup-token` token (`CLAUDE_CODE_OAUTH_TOKEN`, as the Mac keeps its sign-in in the Keychain), Codex with `codex login --device-auth` in a volume of its own (never a copy of `auth.json`); Project folders and worktrees mounted at the same absolute paths keep the database valid in both modes; on OrbStack, reading many small files from a mounted folder was about 3.5× slower than native, writing about the same; the macOS Notifier (`osascript`) and SSH remotes need replacements inside a container.
- Project registration accepts a GitHub remote not named `origin` (today refused as "no GitHub remote").
- Lock migrations so two Forgequor starts at once cannot apply them twice.
- After a hard crash of Forgequor (kill -9, power loss), detached Runner and Check process groups survive; on restart, kill or wait for them before restarting the Step, so two Developers never share a worktree.
- Keep the partial Check results of an interrupted attempt (marked interrupted) instead of deleting them before the Checks run again.
- Live progress survives a page reload or reconnection mid-Step (events kept as they come, not only at the end of the Step).
- Stream Check output live, like the Developer's events.
- Coalesce live "changed" updates so a chatty Agent does not make the UI reload the Run on every event.
- Tileset atlas: an Asset Request for N tiles delivered as one atlas image (Godot TileSet), instead of one file per tile (M2 grilling).
- Produce a Run's Asset Requests in parallel instead of one after the other (image generation burns Quota 3-5x faster, so sequential first).
- A test level for each trap or level entity a feature adds or touches, as some Yet-Another-Platformer traps already have under `game/levels/prototypes/`, so the human can try it at the final Gate in one click; to settle whether it is a Workflow Step, a rule in the Project's builder guide, or part of the spec brief (Dogfood Note #23).
- Try a Run in the Project's own checkout from a button or a `forgequor try <run>` / `forgequor try --back` command, once `pol-17` shows the commands (Dogfood Note #20).
- Animated preview of an Animation Strip in the gallery (frames played in a loop, larger than the 4x a 64 px strip gets today), to judge the motion (real strip test, m2-07).
- Optional first names for the Seats ("Ada, Developer") on the Team page and wherever an Agent is named (Dogfood Note #7, idea, 2026-11-29); needs a field per Seat and a choice of where the name shows.
- A Check that runs the test suite with no network, so a test reaching out fails by itself (alternative to `ap-09`, with the Verifier Agent).

- M2 review follow-ups (2026-11-27), small, fixed in `m3-00b`:
  - the `assets` Review Brief omits palette warnings (spec story 46);
  - Gates do not record their Iteration, so an `assets` Iteration shows no Feedback in the Run detail;
  - a read Run does not expose each attempt's Asset Check failures;
  - Replaced Art stops being given to the Artist after the Asset's first rejection;
  - the two retry budgets add up to 4 Artist Steps per Asset per Iteration: confirm or cap the Quota exposure;
  - a bare Codex `error` event on an unfinished turn is read as an exhausted Quota;
  - the UI's API types are copies of the server's and have drifted (no `rejected` Asset status); a dead "Approve all Assets" label;
  - tests that abandon a Run by SQL instead of the Forge interface; README art path omits `animations`.

## Done

### The `forgequor` command (done 2026-11-29)

A `forgequor` command (start, stop, restart, status, logs, open), installed once with `npm link`, runs Forgequor in the background from any folder, and the UI answers on `http://forgequor.localhost:4170` with a favicon. Source: the human's wish to start and stop the app in one command without thinking (grilled 2026-11-29). Spec: `docs/specs/cli.md`. `cli-02` and `cli-03` both change the launcher: do them one after the other.

- [x] `cli-01` **Start, stop and status in the background**: the human runs `forgequor start` from any folder, gets their terminal back with Forgequor running, and `forgequor stop` ends it with its Agents.
  - Spec: `docs/specs/cli.md`
  - Blocked by: none
  - Acceptance: a launcher module holds the subcommands behind one entry (arguments in, exit code and printed text out; server command, records folder, port, URL opener and readers injected); a `forgequor` executable declared in `package.json` reads `.env` like `npm start` and calls it with the real values, so `npm link` once makes it work from any folder on the linked checkout; `start` runs the same entry point as `npm start` through `tsx`, detached and in its own process group, its output appended to `~/.forgequor/forgequor.log`, its PID in `~/.forgequor/`, waits for the health route and prints `http://forgequor.localhost:<port>`; `start` when already running prints the link and exits 0; an outdated PID file (process gone) is removed quietly; `stop` sends `SIGTERM` to the process group, waits for the exit, removes the PID file and reminds that running Runs restart their Step at the next start; `stop` when not running says so and exits 0; `status` says running or not (exit 0 or 1) with the link; the README has an install-and-use section; launcher tests with a fake server, a temporary records folder and a free port (start, status, stop, start twice, stop twice, outdated PID file); checked by hand with `npm link` and Brave.
- [x] `cli-02` **Start and stop never mislead**: whatever the state of the port or the server, `start` and `stop` say what is going on and never kill what they did not start.
  - Spec: `docs/specs/cli.md`
  - Blocked by: `cli-01`
  - Acceptance: `start` prints git, gh, claude and codex (✓ or ✗ with what to do, read from the health route) and the checkout's branch, with a warning when it is not `main`; `start` refuses (exit 1, clear message) when the port is held by a Forgequor it did not start or by something that is not Forgequor; `stop` refuses a Forgequor it did not start and says where it answers; a server exiting during start, or not answering within two minutes (then stopped), makes `start` print the last 20 lines of the log and exit 1; a server still alive 15 seconds after `SIGTERM` gets `SIGKILL` on its group and a warning that Agents may have survived; `status` shows PID, uptime, link, branch and tools, and reports a Forgequor not started by the command; launcher tests with fake-server modes (foreign Forgequor, not Forgequor, exits at once, never answers, ignores `SIGTERM`).
- [x] `cli-03` **Restart, logs, open and help**: the human restarts, follows the log, opens the UI and finds the subcommands without remembering them.
  - Spec: `docs/specs/cli.md`
  - Blocked by: `cli-01`
  - Acceptance: `restart` stops then starts (and starts when nothing was running); `logs` follows the current log until interrupted, and says when there is no log yet; `open` opens the link with the system opener, warning first when Forgequor is not running; `forgequor` alone, `help` and an unknown subcommand list the subcommands (exit 0 for the first two, 1 for an unknown one); the README lists every subcommand; launcher tests with the fake server and a recorded opener.
- [x] `cli-04` **A favicon drawn from the emblem**: the Forgequor tab and its bookmark are recognisable at a glance.
  - Spec: `docs/specs/cli.md`
  - Blocked by: none
  - Acceptance: a small icon drawn from the emblem (anvil and cube, electric blue and forge orange from `docs/BRAND_IDENTITY.md`, readable at 16 px, no third-party logo) is served with the UI and declared in its page; checked by hand in Brave on the tab and on a bookmark of `http://forgequor.localhost:4170`.
- [x] `cli-05` **Logs archived and cleaned up**: the log stays short, earlier days are kept by date, and nothing older than 14 days is left on the disk.
  - Spec: `docs/specs/cli.md`
  - Blocked by: `cli-01`
  - Acceptance: an archiving module copies the current log to a dated file in `~/.forgequor/logs/` (appending when the day already has one) then empties it, and deletes archives older than `FORGEQUOR_LOG_DAYS` days (default 14, a bad value refused at startup like the other settings); the launcher runs it at each start before the server starts; the launcher tells the server where its log is, and the server runs it every day alongside the Archived Runs purge; a server started by `npm start` (no log file) archives nothing; `FORGEQUOR_LOG_DAYS` is in `.env.example` and the README; tests of the archiving module with a temporary folder and a fixed clock (copy and empty, same day appended, retention, no log file), and a launcher test that a start archives the previous log.

### Polish (done 2026-11-28)

Small fixes found by dogfooding (Dogfood Notes triaged with `/dogfood-triage`).

- [x] `pol-01` **Readable Quota bars**: each vendor shows its five-hour and weekly windows as real gauges the human reads at a glance, instead of the compact "5h 25% resets …" text.
  - Spec: `docs/specs/m4-comfort.md` (Quota bars); Dogfood Note #3
  - Blocked by: none
  - Acceptance: one gauge per window (five-hour, week) with a clear label, the percent used and the reset time apart; the gauge colour follows the status system (orange from a threshold, red when exhausted); an unknown reading stays greyed "unknown" with its age; same data and refresh as today; checked in a browser at 1440 px.
- [x] `pol-02` **Codex Quota read on demand**: the Codex bar is filled at startup and every 5 minutes like Claude's, without waiting for a Codex Step.
  - Spec: `docs/specs/m4-comfort.md` (Quota Reading); Dogfood Note #3
  - Blocked by: none
  - Acceptance: the Codex Runner gains `readQuota()` that starts `codex app-server`, sends `initialize`, `initialized` then `account/rateLimits/read`, and maps `rateLimits.primary` (300 min) and `secondary` (10080 min) to the five-hour and weekly windows (`usedPercent`, `resetsAt` in epoch seconds); it costs no Quota and times out cleanly; a failure leaves the last reading and is logged, never disturbing a Step; the session-file reading after a Step stays as a fallback; unit tests on a recorded answer, plus one real call in the smoke tests.
- [x] `pol-03` **Stable timing tests**: the full suite passes on the first run, every run, so a red run always means a real bug.
  - Spec: none (found while orchestrating, 2026-11-28)
  - Blocked by: none
  - Acceptance: the tests seen failing at random under a full run, then passing on a rerun, are made deterministic (injected clock and `every`, awaited idle points instead of sleeps or real timers, no shared state between files): at least `tests/forge/quota.test.ts` ("asks once more when a Step ends while a reading is under way"), `tests/forge/feature-art.test.ts` ("sends back Asset Requests…"), `tests/forge/parallel-steps.test.ts`, `tests/store/frozen-definitions.test.ts`; the one full run where every test hung about 10 minutes is explained (a lock, a leaked server or process, a database contention) and prevented; the full suite passes 5 runs in a row; tests keep testing through the public interfaces.

- [x] `pol-04` **Keep the last Quota on an empty reading**: when a vendor answers a Quota reading with no figures, the bars keep the last ones instead of turning "unknown".
  - Spec: none (found by the BA run of 2026-11-28: `claude -p /usage` logged "Usage fetch returned a fieldless body" and printed no limits)
  - Blocked by: none
  - Acceptance: a full reading with no percent, no reset time and not exhausted is not recorded nor pushed live; the last reading stays and its age grows; one warning per outage in the log; a later reading with figures is recorded as before; a Forge test drives it with the manual timer; the Team BA finds the Developer's attempt by `stepId`.

### Effort per Seat (done 2026-11-28)

Each Seat gains an effort level next to its Runner and model, picked from the Runner's own levels (read from the CLIs at startup), set by environment, Team page or New Run, recorded on each Step attempt. Source: Dogfood Note #2. Spec: `docs/specs/seat-effort.md`.

- [x] `eff-01` **Runner Catalog and real Codex models**: Forgequor learns each Runner's models and effort levels from the CLIs at startup, and the Team page offers the Codex models the installed Codex really serves.
  - Spec: `docs/specs/seat-effort.md`
  - Blocked by: none
  - Acceptance: a Runner Catalog read once at startup, kept in memory: Codex through `codex app-server` (`initialize`, `initialized`, `model/list`; per model its `supportedReasoningEfforts` and `defaultReasoningEffort`, the `isDefault` model, hidden models skipped; timeout and process group always killed, like the Quota reading), Claude Code from the `--effort` line of `claude --help`; a failing, slow or garbled reading falls back to the built-in list (Claude `low, medium, high, xhigh, max`; Codex `low, medium, high, xhigh, max, ultra`), logged once and flagged; no Quota spent; `GET /api/team` carries the Catalog (models, default model, levels per model, fallback flag) instead of the hand-written aliases; the Team page's model suggestions come from it and the model field stays free text; the fallback is flagged on the Team page; Catalog tests on a recorded `model/list` answer and a fake `claude --help`, one real reading of each in the smoke tests; checked in a browser.
- [x] `eff-02` **Effort set on the Team page reaches the CLI**: the human picks an effort per Seat on the Team page, the next Step runs with it, and the Run detail shows it.
  - Spec: `docs/specs/seat-effort.md`
  - Blocked by: `eff-01`
  - Acceptance: the Seat setting gains an optional effort (schema change on the Team's Seats), read from `FORGEQUOR_<SEAT>_EFFORT` (empty is unset) with environment, then Team, then default precedence and the environment value locked; `PUT /api/team/:seat` accepts `effort` (null or empty clears it); one validation rule against the Catalog for the Seat's effective Runner and model refuses an unknown level or a Runner or model change that strands the effort (400, naming the accepted levels), a locked field is 409; the Team page offers a closed select per Seat ("Runner default" first, levels recomputed when Runner or model changes, a no-longer-valid level shown invalid and blocking Save), in a tested logic module meant to be shared with New Run; the effort is frozen with the Run's Seats and the Step request carries it: Claude `--effort <level>`, Codex `-c model_reasoning_effort="<level>"`, nothing added when empty; Step attempts record the effort (schema change, older attempts read null); the Run detail shows it after the model in the Step rail and in "Seats used" (grouped by Runner, model and effort), nothing added for the Runner default; GLOSSARY gains Effort and Runner Catalog; Forge tests on the real database, route tests, Runner tests with the fake CLI, `runDetail.ts` tests, the Team BA sets an effort and sees it on the next attempt; checked in a browser.
- [x] `eff-03` **Effort for one Run in New Run**: the human gives one Run a different effort from the Team's, from the Seats section of New Run.
  - Spec: `docs/specs/seat-effort.md`
  - Blocked by: `eff-02`
  - Acceptance: `POST /api/runs` accepts `effort` in each Seat override, checked by the same rule (400 invalid, 409 locked); New Run's Seats section offers the same closed select through the shared logic module, sends only what differs from the Team, and keeps an environment-held effort locked; the override is frozen with the Run's Seats at start, so a later Team change leaves the Run alone; Forge and route tests on overrides, checked in a browser.
- [x] `eff-04` **Refuse to start on an invalid effort variable**: Forgequor stops at startup when a `FORGEQUOR_<SEAT>_EFFORT` holds a level its Seat cannot run.
  - Spec: `docs/specs/seat-effort.md`
  - Blocked by: `eff-02`
  - Acceptance: after the Catalog is read and before the server listens, each environment-held effort is checked against its Seat's effective Runner and model; a failure stops Forgequor with a message naming the variable and the accepted levels; a pure function from environment settings and Catalog to "fine" or the list of faults, tested directly, `main` only acts on its answer; invalid environment Runners and models keep today's behaviour.

### Project removal and purge now (done 2026-11-28)

Remove a **Project** from Forgequor (active Runs abandoned, every Run deleted, the human's repository untouched beyond what Archiving removes, typed-name confirmation, resumable after a failure) and purge Archived Runs on demand, per Project or for all. Source: Dogfood Note #1. Spec: `docs/specs/project-removal.md`.

- [x] `rm-01` **Purge Archived Runs now**: the human clears Archived Runs on demand, for every Project from the top of the Projects screen or for one Project from its new Danger zone, without waiting 60 days.
  - Spec: `docs/specs/project-removal.md`
  - Blocked by: none
  - Acceptance: a Forge operation deletes the Archived Runs in scope (all Projects or one), whatever their age, with everything that belongs to them, and returns the count; active and finished-not-Archived Runs are never touched; the daily purge is unchanged; the log uses the daily purge's wording; an HTTP route (400 bad input, 404 unknown Project); "Purge Archived Runs" at the top of the Projects screen and a red Danger zone at the bottom of the Project form with "Purge its Archived Runs now"; a simple confirmation states the count; buttons disabled with "No Archived Run" at zero; a "Starting over" section in the README (stop Forgequor, drop the database or its Docker volume, empty the worktrees folder); Forge tests on the real database, route tests, front logic in a tested module, checked in a browser.
- [x] `rm-02` **Remove a Project without active Runs**: the human removes a Project from its Danger zone after typing its name; Forgequor forgets it and every Run it had, and the repository stays as it is.
  - Spec: `docs/specs/project-removal.md`
  - Blocked by: `rm-01`
  - Acceptance: a removal preview read (Runs count, active Runs with their pull request, Archived count); the Project gains a removal mark (schema change); finished Runs not yet Archived go through the Archive clean-up on disk, then every Run is deleted by cascade, then the Project with its own settings (Skill Packs and other per-Project rows, by cascade); the Project's folder, its other branches and GitHub are untouched; Dogfood Notes unchanged; re-registering the same folder gives a fresh Project; a Project with an active Run is refused with a clear message (lifted by rm-03); the confirmation enables Remove only when the typed name matches exactly and shows the Runs count; the sidebar falls back to All Projects; counts logged; Forge tests on the real database with temporary repositories, route tests (404, 400, 409), front logic tested, checked in a browser.
- [x] `rm-03` **Abandon active Runs and resume after a failure**: removing a Project with work in progress abandons it like the Abandon button, and a removal that fails half-way can be retried.
  - Spec: `docs/specs/project-removal.md`
  - Blocked by: `rm-02`
  - Acceptance: the removal abandons each Queued, Running, Waiting, Paused and Approved Run through the existing abandon (open pull request closed and remote branch deleted, a merged one ends Merged, a running Step stopped) and no longer refuses; the confirmation lists the active Runs with the pull request each will close; while the removal mark is set, launching a Run on the Project is refused and the scheduler never starts its Queued Runs; a code host failure stops the removal, keeps the Project and its mark, and names the failing step (502); the Projects screen shows "Removal interrupted" with Retry, across restarts, never resumed automatically; a retry picks up where it stopped; Forge tests with a fake code host failing then answering, route tests, checked in a browser.

### UI refresh (done 2026-11-28)

New information architecture and cinematic restyle of the web UI (direction B): Runs home with "Waiting for you" pinned, left sidebar with Project selector and Gate count, `vue-router` with a URL per Run, Gate and Project, Run detail as Step rail plus panel with fixed Gate actions, a status system (colour, glyph and label), shared loading, empty and error states, an accessibility floor, and design tokens as CSS variables. Desktop only, dark only. Spec and mockups: `docs/specs/ui-refresh/README.md`.

Every item must match its mockup in `docs/specs/ui-refresh/` (same layout, components, tokens and wording): checked by a browser screenshot next to the mockup, plus the full test suite. Where M4 shipped after the mockups: Team, Workflows and Dogfood Inbox become real sidebar entries in the mockups' order; Quotas are one bar per vendor at the top of every screen (M4 decision), not a sidebar page; Skill Packs stay in Projects, since they are chosen per Project.

- [x] `ui-01` **A URL per screen**: the human can share or refresh `/runs`, `/runs/:id`, `/new`, `/projects/:id`, `/workflows`, `/team` and `/inbox` and land on the same place; Back and Forward work.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: none
  - Acceptance: `vue-router` replaces the tab state; every current screen is reachable by its URL and a refresh keeps it; an open Gate is reachable through its Run's URL; an unknown URL or Run shows a clear not-found message; the server serves the app for these paths; **+ Note** takes its tab and Run from the route; the look is unchanged; existing tests pass.
- [x] `ui-02` **Design tokens and app shell**: every screen sits in the mockups' shell: left sidebar with logotype, **+ New Run**, Project selector placeholder, navigation and **+ Note** at the bottom, the Quota bars at the top.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-01`
  - Acceptance: `tokens.css` copied as is and `shell.css` turned into one layout component; sidebar matches `runs.html` (logotype FORGE/QUOR, New Run, Project button, nav Runs, Projects, Team, Workflows, Dogfood Inbox with its badge, **+ Note** at the bottom replacing the floating button); one Quota bar per vendor at the top of every screen; dark theme only; Orbitron, Inter and JetBrains Mono with system fallbacks; `aria-current` on the active entry and `:focus-visible` everywhere; existing screens render inside unchanged otherwise.
- [x] `ui-03` **Status system and shared states**: every status reads the same everywhere, and every screen shows the same loading, empty and error states.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-02`
  - Acceptance: one status component with colour, glyph and label (running blue ●, waiting for you orange ●, done green ✓, failed red ✕, idle grey ○, paused ‖) as in the mockups' chips; green and red used for results only; shared loading, empty (with the next step) and error (with Retry) components matching `states.html`; used on every existing screen.
- [x] `ui-04` **One live stream and the Gate count**: the whole app follows one live-events stream, and the sidebar shows how many Gates wait for the human.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-02`
  - Acceptance: a single event stream per browser tab shared by every screen (no screen opens its own); views reload what they missed on reconnection; the Runs entry carries the open-Gate count as in `runs.html`, updated live when a Gate opens or closes; fine-grained patching stays out of scope.
- [x] `ui-05` **Runs home**: the home page is the Runs list with "Waiting for you" pinned at the top, as in `runs.html`.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-03`, `ui-04`
  - Acceptance: Gate cards first, then "Waiting for your merge", then every Run with its lifecycle state, Workflow, current Step, Iteration and time, filterable by state; each row links to the Run's URL; the separate Waiting screen is gone; empty and loading states shown; matches `runs.html`.
- [x] `ui-06` **Project selector**: the human picks a Project in the sidebar and every screen narrows to it.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-05`
  - Acceptance: the selector lists the Projects plus "All Projects"; the choice is kept in the URL and survives a refresh; it filters the Runs home, the merge list and the Gate count, and preselects the Project in New Run; no Project registered shows the empty state that leads to Projects.
- [x] `ui-07` **Run detail**: a Run shows its Steps on a rail and the selected Step beside it, with the Gate actions fixed at the top while a Gate is open, as in `run-detail.html`.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-03`, `ui-04`
  - Acceptance: the rail shows each Step's state, Iteration and Runner (sub-Steps indented); selecting a Step shows its log, output, Feedback, Run Notes and the seats it used; the Gate bar stays fixed while scrolling; the review Gate shows remarks, Runner chips and the Consolidator's disagreement; the live log has `aria-live`; abandon stays available; matches `run-detail.html`.
- [x] `ui-08` **Conversation and Spec Gates**: the Conversation Gate and the Spec Gate use the Run detail pattern, as in `run-gate-conversation.html` and `run-gate-spec.html`.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-07`
  - Acceptance: the conversation with the Griller shows its rounds and recommended answers, an answer box and "Confirm summary"; the spec Gate renders the spec with approve or reject with Feedback; both keep the Gate bar fixed and the rail visible; match their mockups.
- [x] `ui-09` **Asset Gate**: the Asset Gate uses the Run detail pattern, as in `run-gate-assets.html`.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-07`
  - Acceptance: gallery at real size and magnified with pixel-sharp rendering; Asset Checks per Asset; Feedback per rejected Asset; version history; Gate bar fixed and rail visible; matches `run-gate-assets.html`.
- [x] `ui-10` **New Run**: launching a Run looks like `new-run.html` and shows what the Run will ask of the human.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-03`
  - Acceptance: Workflow choice, subject, solo or duo review, seats (with locked fields shown as locked); a preview of the Steps and of the Gates that will need the human; the Quota hint when both vendors are read; launching opens the new Run's URL; matches `new-run.html`.
- [x] `ui-11` **Projects**: the Projects screen looks like `projects.html`.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-03`
  - Acceptance: list of Projects with Checks, Setup, slots, Art Direction and Skill Packs; each Project has its own URL; the system warning banner appears when a required tool is missing; matches `projects.html`.
- [x] `ui-12` **Workflows, Team, Inbox and the note popup**: the screens M4 and the Dogfood Notes added follow the same design system.
  - Spec: `docs/specs/ui-refresh/README.md`
  - Blocked by: `ui-03`
  - Acceptance: Workflows, Team and Dogfood Inbox use the shell's panels, chips, forms and shared states; the note popup stays fully on screen at any window height; no behaviour changes; consistent with the round-2 mockups.

### Dogfood Notes (done 2026-11-28)

**Dogfood Notes** jotted from a floating **+ Note** button, a **Dogfood Inbox** tab, a Markdown **Dogfood Export** of selected notes, and a `/dogfood-triage` skill. Spec: `docs/specs/dogfood-notes.md`.

- [x] `dogfood-01` **Jot a Dogfood Note**: from any tab the human clicks **+ Note**, picks a nature (feedback or idea) and a target (workflow, feature, display, other; pre-selected from the tab), types a text and saves; the app records it with its context and closes the popup with a short "noted" message.
  - Spec: `docs/specs/dogfood-notes.md`
  - Blocked by: none
  - Acceptance: **+ Note** is visible on every tab; only the text is required and an empty text is refused with a clear message; what was typed is kept if saving fails; the tab, the Run or Project in view (shown as text, for example "Run #42") and the date are attached automatically; a note without Run or Project is accepted; an unknown Run or Project, or an invalid nature or target, is refused; notes are stored with source `internal`, status `new`, and never deleted or edited; the glossary defines **Dogfood Note**, **Dogfood Inbox** and **Dogfood Export** and says they are not a **Gate**'s **Feedback**; Forge core tests on the real database cover creation and refusals, HTTP route tests cover request shape and error mapping.
- [x] `dogfood-02` **Review notes in the Dogfood Inbox**: an Inbox tab lists the notes newest first, with a badge counting the new ones, filters, and buttons to triage or dismiss them.
  - Spec: `docs/specs/dogfood-notes.md`
  - Blocked by: `dogfood-01`
  - Acceptance: each note shows nature, target, text, date and origin; filters by status, nature and target; the badge counts `new` notes and updates after a change; a note can go `new` → `triaged` (with an optional free-text reference) or `dismissed`, and back to `new`; triaged and dismissed notes stay listed; only status and reference ever change; Forge core tests cover filters, the count, allowed transitions and the kept reference.
- [x] `dogfood-03` **Export selected notes**: the human selects notes in the Inbox and clicks **Export** to get one Markdown file, written in `docs/dogfood/` and offered for download.
  - Spec: `docs/specs/dogfood-notes.md`
  - Blocked by: `dogfood-02`
  - Acceptance: checkboxes per note plus "select all" for the current filter; the file is named `export_forgequor_<date>_<time>.md`; it has a header with the export date and note count, then one section per target with notes ordered by date, each showing ID, date, nature, target, origin as text, triage reference when present, and the text verbatim; the folder is configurable, defaults to `docs/dogfood/` and is created when missing; exporting changes no status; an empty selection and an unwritable folder give clear errors; Forge core tests cover content, grouping, ordering and file writing in a temporary folder.
- [x] `dogfood-04` **Triage notes with `/dogfood-triage`**: a Forgequor skill reads an export file, groups its notes by theme, proposes what each group becomes, and turns the kept ones into roadmap items once the human agrees.
  - Spec: `docs/specs/dogfood-notes.md`
  - Blocked by: `dogfood-03`
  - Acceptance: the skill lives with the Forgequor-only skills and is linked by `scripts/link-skills.sh`; for each group it proposes a roadmap item, a spec to write, the icebox or dismissal; nothing is written before the human agrees; kept groups go through `/to-spec` or `/to-tickets`; it ends with the note IDs to mark triaged or dismissed and where each went; `skills/README.md` has a "Dogfooding" section explaining the flow (+ Note → Inbox → Export → `/dogfood-triage` → roadmap) and why; the role table in `CLAUDE.md` mentions it; checked by hand on a real export.

### M4 Comfort (done 2026-11-28)

- Spec: `docs/specs/m4-comfort.md`. Items below.
- **M4a, running it day to day:** **Archive** as soon as a Run ends (worktree and local branch removed, remote branch too when abandoned or closed unmerged, startup catch-up), purge after `FORGEQUOR_ARCHIVE_DAYS` (60), macOS notifications (Gate, Escalation, Quota pause, pull request merged or closed; `FORGEQUOR_NOTIFICATIONS=off`), one **Quota** bar per vendor at the top (Claude from the free `claude -p "/usage"` at startup, after each Step and every 5 minutes; Codex from its session file after each Step; greyed when unknown).
- **M4b, setting it up:** Team page for seats in the database (an environment variable wins and locks the seat), per-Run seat overrides in New Run frozen at start, **Skill Packs** per Project (`forgequor` excluded), read-only Workflows page with validation errors and `POST /api/workflows/validate`, `/to-workflow` shared skill (reuse a close Workflow first, Step-type reference kept in sync by a test).

#### M4a Running it day to day

- [x] `m4-01` **Archive a Run when it ends**: a merged, closed or abandoned Run leaves no worktree or local branch behind and stays readable.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: none
  - Acceptance:
    - right after a Run becomes merged, closed or abandoned, whatever caused it, its worktree and local branch are removed and it gets an archived-at time; its outcome state is kept (Archived is a mark, not a state; the glossary says so);
    - an abandoned Run, or a pull request closed unmerged, also has its remote branch deleted (the Code Host gains branch deletion, the fake records it); after a merge the remote branch is left alone;
    - a target already gone counts as done; a step that fails is logged, does not stop the others, and the Run is archived anyway;
    - an Approved Run keeps its worktree;
    - an Archived Run's detail still shows its Run Notes, reviews, Gates, transcripts and attempts, and "files removed, see the pull request" where it would read the worktree (Asset previews included);
    - the Runs tab hides Archived Runs by default, with a filter to show them;
    - Forge core tests with temp repos and bare remotes cover each outcome and a worktree already gone.
- [x] `m4-02` **Startup catch-up and purge**: old finished Runs are archived and, after the delay, deleted.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: `m4-01`
  - Acceptance:
    - at startup, every finished Run without an archived-at time is archived the same way, before live Runs resume;
    - Runs archived more than `FORGEQUOR_ARCHIVE_DAYS` (default 60) days ago are deleted with everything that belongs to them; a Run that is not Archived is never purged;
    - the purge runs at startup and every 24 hours, and logs how many Runs it deleted;
    - Forge core takes an injectable clock; tests drive the delay with it.
- [x] `m4-12` **Keep an Archived Run's Run Notes**: archiving removes the worktree, but the Run Notes that lived only there stay readable.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: `m4-01`
  - Acceptance:
    - just before `archive()` removes the worktree, every text file under its `.forgequor/` is copied into a `run_notes` table (run id, path relative to `.forgequor/`, content, size), deleted with the Run by the purge; binary files (the replaced Asset images) and files over 1 MB are skipped and logged; a failed copy is logged and does not stop archiving;
    - the startup catch-up archives the same way, so old Runs get their notes copied too;
    - the Run detail (`GET /api/runs/:id`, `GET /api/runs/:id/notes?path=`) lists an Archived Run's Run Notes and the Run page shows a note (Markdown rendered, anything else as preformatted text);
    - the glossary's Archive entry says Run Notes are kept in the database;
    - Forge core test on temp repos: a Run with Markdown, JSON and binary notes is abandoned, the worktree is gone, text notes are readable through the Run detail, the binary is skipped, and the purge removes them.
- [x] `m4-03` **macOS notifications**: the human hears about a Run that needs them without watching the tab.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: none
  - Acceptance:
    - a Notifier port in Forge core's dependencies (title, message); `osascript` in production, a recording fake in tests, a silent one with `FORGEQUOR_NOTIFICATIONS=off`;
    - a notification when a human Gate opens, an Escalation opens, a Run pauses on an exhausted Quota (with its reset time when known), and the pull request poller finds a pull request merged or closed; none when a Step simply finishes;
    - the message names the Run (`Run #42 "Title"`) and what happened;
    - a throwing Notifier is logged and never changes a Run;
    - the BA keeps notifications off.
- [x] `m4-04` **Claude Quota bar**: the human sees Claude's five-hour and weekly percentages at the top of the app.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: none
  - Acceptance:
    - a Quota Reading (per window: percent used and reset time, each possibly unknown; exhausted or not; read-at time) is defined in the glossary;
    - the Runner port gains an optional reading on a Step result and an optional on-demand `readQuota()`;
    - the Claude Runner's `readQuota()` parses `claude -p "/usage" --output-format json` ("Current session", "Current week (all models)"); unparseable text gives an unknown reading, never an error; a Step's `rate_limit_event` gives a partial reading;
    - Forge core stores the latest reading per vendor in the database, reads Claude at startup, after every Claude Step and every 5 minutes (clock-driven in tests), and pushes each reading on the live-events stream;
    - `GET /api/quota` returns both vendors with the reading's age;
    - a compact bar per vendor at the top of every tab, greyed "unknown" without a reading, with its age;
    - Runner contract tests against a fake CLI replaying the real `/usage` text and an unparseable one; the Claude smoke test makes one real `readQuota()` call.
- [x] `m4-05` **Codex Quota bar and Quota pauses**: Codex's bar fills in, and a paused Run's bar reads exhausted.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: `m4-04`
  - Acceptance:
    - after each Step, the Codex Runner reads the last `token_count` `rate_limits` of the session file named after the thread id (`primary` five-hour, `secondary` weekly); a missing or unreadable file gives no reading;
    - a Quota pause on any Runner records an exhausted reading with its reset time;
    - Runner contract tests with a fake session file, and without one.

#### M4b Setting it up

- [x] `m4-06` **Team page**: the human sets each seat's Runner and model in the app, without a restart.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: none
  - Acceptance:
    - Team settings stored in the database per seat; a seat's Runner and model each resolve as environment variable, then Team setting, then default;
    - seats are resolved when a Run starts, so a change applies to the next Runs without a restart;
    - `GET /api/team` gives each seat's effective Runner and model, where each comes from, and the variable name when locked; `PUT /api/team/:seat` refuses an unknown seat or Runner and a seat locked by the environment;
    - a Team tab with a short model list per Runner plus a free identifier, locked seats read-only with their variable named;
    - a seat with a Runner Forgequor cannot start still opens an Escalation naming it.
- [x] `m4-07` **Seats per Run**: one Run can use other seats than the default, and shows what it used.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: `m4-06`, `m4-05`
  - Acceptance:
    - New Run has a folded "Seats" section filled from `GET /api/team`; `POST /api/runs` accepts per-seat overrides, validated like the Team page;
    - a Run freezes its effective seats at start; its Agent Steps use them, also after a restart; Runs from before M4 resolve seats as before;
    - the Run detail shows the Runner and model each Agent Step used;
    - New Run warns, without blocking, next to a seat whose Runner's Quota is exhausted, with the reset time.
- [x] `m4-08` **Skill Packs per Project**: a Project's Agents get the packs it picked on top of `shared`.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: none
  - Acceptance:
    - the packs offered are Forgequor's Skill folders except `shared` (always given) and `forgequor`;
    - a Project's choice is stored with it and changed from its page (`PUT /api/projects/:id/skill-packs`, refusing an unknown pack);
    - at a Run's start, `shared` then each chosen pack is placed for Claude and Codex, never committed; a Project's own Skill wins, and between packs the first placed wins;
    - a change affects only Runs launched afterwards.
- [x] `m4-09` **Workflows page and validation endpoint**: the human sees every Workflow a Project offers, and why an invalid one is not offered.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: none
  - Acceptance:
    - `GET /api/projects/:id/workflows` returns every Workflow with its source, whether it overrides a built-in one, its Steps (id, type, Agent, `needs`, `when`), its YAML and its validation errors; launch keeps offering only valid ones;
    - `POST /api/workflows/validate` takes YAML text (optionally a Project) and returns the full error list, empty when valid, storing nothing;
    - a read-only, minimal Workflows tab: list, Steps table, YAML, errors.
- [x] `m4-10` **`/to-workflow` skill**: a need becomes a valid Project Workflow without learning the engine.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: `m4-09`
  - Acceptance:
    - a `shared` Skill that first proposes reusing or adjusting a close existing Workflow, otherwise writes `<name>.yaml` in the Project's Workflows folder from the real Step types, validates it through `POST /api/workflows/validate` (configurable address, local default) and fixes it, or tells the human to open the Workflows page when Forgequor does not answer;
    - it carries a reference of the Step types and the built-in Workflows; a test checks both match the code;
    - `skills/README.md` lists it.
- [x] `m4-11` **M4 BA scenarios**: archiving and Quota readings checked for real.
  - Spec: `docs/specs/m4-comfort.md`
  - Blocked by: `m4-02`, `m4-05`
  - Acceptance:
    - a Run abandoned at its final Gate ends with no worktree, no local branch and no remote branch on the sandbox, and still shows its Run Notes and reviews;
    - after a Claude Step, `GET /api/quota` returns a Claude reading with percentages;
    - notifications stay off; the README of the BA suite lists the new scenarios.

### M3b The team (done 2026-11-28)

Griller with a **Conversation Gate** (it writes the Project's glossary and ADRs and produces Asset Requests), Spec Writer, Architect, solo or duo review (chosen at Run launch) with **Consolidator** (an unsettled reviewer disagreement opens a **Gate** with its recommendation), and the default `feature` and `bugfix` Workflows. `feature`: Griller ⇄ human → spec Gate → Spec Writer → Gate → Architect → Artist → Asset Gate (skipped without Asset Requests) → Developer → Checks → Reviewer(s) + Consolidator ⇄ Developer → pull request + Review Brief → final Gate.

- Spec: `docs/specs/m3b-the-team.md`. Items below.
- Decided in the grilling (round 1):
  - the Griller writes its transcript to the Run Notes, the Project's glossary and ADRs as Deliverables, and Asset Requests in a structured Run Note that Forgequor validates like launch input (fresh fetch), sending invalid ones back to the Griller;
  - Conversation Gate: one round of questions at a time, the human answers in one message, the Griller resumes the same Claude session (the Claude Runner gains session persistence for this only), proposes a summary at the end and the human confirms or goes on; the transcript is saved at each exchange;
  - that confirmation is the first decision point; then the Spec Writer (`to-spec`, no questions) writes `docs/specs/<slug>.md` as a Deliverable, no tickets, and a spec Gate shows it rendered: approve, or reject with Feedback to redo it;
  - the Architect writes an Implementation Plan to the Run Notes (modules, test seams, order of small steps) and a Project ADR when warranted; no Gate after it;
  - review: solo is one Reviewer on Claude; duo is two read-only Reviewers in parallel (Claude, and Codex in its read-only sandbox) plus the Consolidator, who checks each remark against the code and opens a Gate on an unsettled disagreement; each Reviewer uses `code-review` (standards and spec); changes requested go back to the Developer, capped by `max_attempts`, then an Escalation;
  - `bugfix`: a bug description, the Developer with `diagnosing-bugs` writing a failing test first, Checks, solo review by default (duo at launch), pull request, final Gate.
- Decided in the grilling (round 2):
  - default Runners: Claude for the Griller, Spec Writer, Architect, Developer, Reviewer A and Consolidator; Codex for Reviewer B and the Artist; set through environment variables until M4;
  - minimal Skill Packs move into M3b: at each Run's start Forgequor places its own `shared` pack in the worktree (`.claude/skills` and `.agents/skills`), never committed, and a skill the Project has itself wins; choosing packs per Project stays in M4;
  - the `feature` Developer gets the task, the spec, the Implementation Plan and the approved Assets' paths; a final Gate rejection sends it back with the Feedback; an Escalation can go back to any earlier Step, the Griller included, which reopens the conversation;
  - a `feature` Run starts from a free-text subject and a solo or duo review choice (duo by default; solo by default for `bugfix`).
- [x] `m3-10` **Shared Skill Pack in every Run**: Agents find the skills they need in any Project.
  - Spec: `docs/specs/m3b-the-team.md`
  - Blocked by: none
  - Acceptance:
    - at a Run's start Forgequor places its `shared` Skill Pack in the worktree, for Claude and for Codex, never committed;
    - a skill the Project already has wins over the pack's;
    - tested with a Project that has none of the skills and one that overrides one.
- [x] `m3-11` **`bugfix` with a solo Reviewer**: a bug goes from description to reviewed pull request.
  - Spec: `docs/specs/m3b-the-team.md`
  - Blocked by: `m3-04`, `m3-10`
  - Acceptance:
    - a Reviewer Agent (Claude by default) uses `code-review` against the Project's standards and the Run's task or spec, and writes a Review ending in pass or changes requested;
    - changes requested loops back to the Developer, capped by `max_attempts`, then an Escalation;
    - `bugfix` takes a bug description; the Developer uses `diagnosing-bugs` and writes a failing test first; then Checks, review, pull request, final Gate;
    - the Run form offers solo or duo review, solo by default for `bugfix`.
- [x] `m3-12` **Duo review and Consolidator**: two models review, one review reaches the Developer.
  - Spec: `docs/specs/m3b-the-team.md`
  - Blocked by: `m3-11`, `m3-06`
  - Acceptance:
    - duo runs a Claude Reviewer and a Codex Reviewer in parallel, both read-only (Codex in its read-only sandbox);
    - the Consolidator (Claude) checks each remark against the code and writes one Review;
    - a disagreement it cannot settle opens a Gate carrying its recommendation;
    - Runners per Agent default as decided and can be changed through environment variables.
- [x] `m3-13` **`feature` v0: Griller and Conversation Gate**: a subject becomes code after a grilling.
  - Spec: `docs/specs/m3b-the-team.md`
  - Blocked by: `m3-11`, `m3-10`, `m3-08`
  - Acceptance:
    - the Claude Runner can keep and resume a session, for Conversation Gates only;
    - the Griller uses `grill-with-docs`, asks one round at a time; the Run waits; the human answers in one message in a chat in the UI; the same session resumes;
    - the transcript is saved to the Run Notes at each exchange and survives a restart;
    - the Griller ends with a summary the human confirms or continues from; the Project's glossary and ADRs it changed are committed;
    - `feature` v0 is Griller → Developer → Checks → review (duo by default) → pull request → final Gate, launched from a free-text subject;
    - going back to the Griller from an Escalation reopens the conversation.
- [x] `m3-14` **Spec Writer and spec Gate**: the grilling becomes a spec the human approves.
  - Spec: `docs/specs/m3b-the-team.md`
  - Blocked by: `m3-13`
  - Acceptance:
    - the Spec Writer uses `to-spec` without asking questions and writes `docs/specs/<slug>.md` in the Project, committed in the pull request, with no tickets;
    - a spec Gate shows the spec rendered; approve goes on, reject with Feedback has it redone;
    - the Developer is given the spec.
- [x] `m3-15` **Architect and Implementation Plan**: the Developer follows a plan.
  - Spec: `docs/specs/m3b-the-team.md`
  - Blocked by: `m3-14`
  - Acceptance:
    - the Architect reads the spec and the code and writes an Implementation Plan to the Run Notes (modules, test seams, order of small steps);
    - it writes a Project ADR when a decision warrants one; no Gate follows it;
    - the Developer is given the plan.
- [x] `m3-16` **Art inside `feature`**: the grilling can order art that the code then uses.
  - Spec: `docs/specs/m3b-the-team.md`
  - Blocked by: `m3-13`, `m3-05`
  - Acceptance:
    - the Griller produces Asset Requests in a structured Run Note, validated like launch input on the fresh branch, invalid ones going back to it;
    - the Artist and the Asset Gate run only when there are Asset Requests;
    - the Developer is given the approved Assets' paths.

### M3a Workflow engine (done 2026-11-28)

The engine behind every Workflow, with no change visible to the human: a deeper Workflow seam, YAML **Workflows** with parallel **Steps**, a configurable cap on automatic attempts (default 3), **Escalation** with more choices than abandon, and the `developer` and `assets` Workflows rewritten as YAML with unchanged behaviour.

- Spec: `docs/specs/m3a-workflow-engine.md`. Items below.
- Decided in the grilling: built-in Workflows live in Forgequor, a Project adds or overrides one in `forgequor/workflows/` at its root; a Run freezes the Workflow it started with; an invalid YAML is not offered at launch; Escalations offer retry (optional Feedback), go back to an earlier Step (with Feedback) or abandon; order: m3-00a, m3-00b, seam, engine, `developer` then `assets` in YAML with existing tests unchanged, richer Escalations.
- Workflow YAML (ADR 0007): Steps with `id`, a coded type (`agent`, `checks`, `gate` with its kind, `publish`, coded composites such as `artist`), `needs` (independent Steps run in parallel), `on_reject` with `max_attempts` (default 3) for automatic loops, Iterations (human-driven) staying uncapped, and one `when` condition; only `readonly` Steps run in parallel and fail if they change anything outside the Run Notes; a slot is per Run; going back to an earlier Step replays the Steps after it without reverting files.
- Prefactor in M3a (M2 branch review): deepen the Workflow seam. The core imports a dozen asset helpers and `startRun` writes asset rows itself, `WorkflowContext` has ~17 members, and Step-result handling is copied in both Workflows; YAML Workflows need a seam where adding one touches no core code.
- [x] `m3-00a` **Approved Runs free their slot**: a Run releases its Project slot as soon as it is Approved, and Approved Runs stay easy to find until merged (from the M2 real tests, where open sandbox PRs blocked the queue twice).
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: none
  - Acceptance:
    - an Approved Run no longer counts against its Project's concurrency limit, and becoming Approved starts the next Queued Run;
    - "Waiting for you" gains a "Waiting for your merge" list: every Approved Run, all Projects, with its pull-request link, until merged or closed;
    - the Runs list shows every Run in every state (the human once could not find a Run there; check it by hand and fix what hides one).
- [x] `m3-00b` **M2 review follow-ups**: the small gaps the M2 branch review found (listed below under "M2 review follow-ups").
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: `m3-00a`
- [x] `m3-01` **One Step executor, a small context**: how a Step's result becomes progress, an Escalation or a Pause is written once and used by both Workflows.
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: `m3-00b`
  - Acceptance:
    - one executor runs every Agent Step, records its attempts and streams progress; success moves on, failure or timeout opens an Escalation, Quota exhaustion pauses;
    - the copies in the `developer` and `assets` Workflows are gone;
    - the context handed to a Step holds the Run (Project, worktree, branch), the stop signal, the Agent seat it needs and a few operations, with no raw database pool;
    - every existing test passes unchanged.
- [x] `m3-02` **Assets out of the core**: the Forge core knows nothing about Assets.
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: `m3-01`
  - Acceptance:
    - each Gate kind (final, asset, escalation) is a module that knows its choices, validates and records a decision and says where the Run goes next; the core's decide operation delegates to it;
    - a Workflow declares its launch inputs, and the Step types that use one validate and store it at launch inside the core's transaction;
    - Asset Request validation, Asset rows, verdicts and Asset images live behind the `artist` Step type and the `asset` Gate kind;
    - every existing test passes unchanged.
- [x] `m3-03` **Workflow definitions**: a YAML Workflow turns into a validated definition or a full list of errors.
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: none
  - Acceptance:
    - steps with `id`, `type` (`agent` with `agent`, `checks`, `gate` with `final` or `asset`, `publish`, `artist`), optional `needs`, `readonly`, `on_reject`, `max_attempts` (default 3), `when`; the Workflow's name, description and launch inputs;
    - errors, each with its location and all at once: duplicate id, unknown type, unknown id in `needs` or `on_reject`, a `needs` cycle, Steps that can run together without both being read-only, a `when` input neither given at launch nor produced by a Step it depends on;
    - the built-in `developer` and `assets` YAML files ship with Forgequor and validate;
    - tested directly at the module's interface; a pure-JavaScript YAML parser is the only new dependency.
- [x] `m3-04` **The engine runs `developer` from YAML**: Runs follow a frozen definition, starting with `developer`.
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: `m3-02`, `m3-03`
  - Acceptance:
    - a Run stores the definition it started with; Runs created before M3a get their built-in definition at migration;
    - Steps start when what they need is done or skipped; `when` is evaluated when a Step is ready, on inputs given at launch or produced by earlier Steps (a produced input is validated like launch input and an invalid one goes back to its Step);
    - a rejecting Step loops back to its `on_reject` target and replays what follows; automatic loops past `max_attempts` open an Escalation saying so; Gate rejections start a new Iteration with no cap;
    - each Step's state (waiting, running, done, skipped, failed, attempts) is persisted per Iteration and shown in order in the Run detail;
    - a restart or a resume after a Pause restarts only the Steps that were running;
    - `developer` runs from its YAML (`max_attempts: 3` on Checks) and every existing test passes unchanged.
- [x] `m3-05` **`assets` runs from YAML**: the art Workflow follows its definition too.
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: `m3-04`
  - Acceptance:
    - `assets` is `artist` → asset Gate (`on_reject: artist`) → `publish`, the Run being Approved after Publish;
    - `artist` is a coded composite that still draws each Asset Request in turn with its Asset Checks and retries;
    - every existing test passes unchanged.
- [x] `m3-06` **Parallel read-only Steps**: independent read-only Steps run at the same time.
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: `m3-04`
  - Acceptance:
    - read-only Steps whose needs are met start together and really overlap (tested with a test Workflow);
    - after a read-only Step, any change outside the Run Notes fails it and opens an Escalation naming the files;
    - a Run counts once against its Project's limit however many of its Steps run.
- [x] `m3-07` **Project Workflows and the Run form**: a game can bring its own Workflows.
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: `m3-04`
  - Acceptance:
    - a Project's Workflows are read from `forgequor/workflows/*.yaml` on the freshly fetched default branch, at form load and at launch;
    - a Project Workflow named like a built-in one replaces it for that Project; the form marks each Workflow built-in or Project;
    - an invalid Workflow is listed with its errors and refused at launch;
    - the Run form builds itself from the chosen Workflow's launch inputs;
    - a Run keeps its frozen Workflow after the YAML changes.
- [x] `m3-08` **Escalations with choices**: the human can retry, go back or abandon.
  - Spec: `docs/specs/m3a-workflow-engine.md`
  - Blocked by: `m3-04`
  - Acceptance:
    - retry runs the failed Step again with a fresh attempt budget and the optional Feedback;
    - go back lists the done Steps before the failed one; the chosen one and every Step after it replay in order with the required Feedback, without reverting files;
    - abandon stays available;
    - Feedback reaches replayed Agent Steps like Gate Feedback does.


### M2 Assets (done 2026-11-27)

Codex **Runner**, **Artist**, an `assets` **Workflow** (Artist → asset **Gate** → PR), generic Gate + **Feedback** + **Iteration** mechanism, **Art Direction** read from the Project, asset gallery in the UI. Unblocks the first game.

- Spec: `docs/specs/m2-assets.md`.

- [x] `m2-01` **Workflows out of the core**: the M1 sequence moves behind an internal Workflow interface, ready for a second Workflow.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: none
  - Acceptance:
    - the Run lifecycle (slots, queue, Pause, restart, Gates, pull-request follow-up) stays in the Forge core, while the `developer` Workflow owns its Steps;
    - every Run carries its Workflow name; existing Runs are `developer` Runs;
    - the Workflow shows in the Runs list and the Run detail;
    - behaviour is unchanged: every existing test passes untouched.
- [x] `m2-02` **Reject a developer Run with Feedback**: the human can ask for changes instead of abandoning.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-01`
  - Acceptance:
    - a `developer` Run's final Gate offers approve, abandon, or reject with a required written Feedback; an Escalation stays abandon-only;
    - rejecting starts a new Iteration: the Developer works in the same worktree with the task, this Feedback and earlier ones;
    - the Checks run again with a fresh retry budget;
    - new commits are pushed to the same pull request, and a new Review Brief comment is posted;
    - the final Gate opens again, with no limit on Iterations;
    - the Run detail lists the Iterations.
- [x] `m2-03` **Codex Runner adapter**: a Step can run through Codex headless, sandboxed, behind the Runner seam (ADR 0006).
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: none
  - Acceptance:
    - runs `codex exec` with JSON output in the worktree, in the workspace-write sandbox, with approval prompts off, the Agent's instructions and the configured model, one fresh session per Step;
    - it runs in its own process group and can be cancelled like the Claude Runner;
    - a succeeded result carries the generated images, which the adapter collects itself from Codex's home folder by thread; the Claude Runner returns none;
    - a usage-limit turn failure with a retry time becomes Quota exhausted with that reset time; an image limit reported in the final message becomes Quota exhausted without one; anything else is a failure;
    - startup reports a missing or logged-out `codex`;
    - the contract suite passes against a fake `codex` with a temporary `CODEX_HOME` (success with and without an image, both limits, unreadable output, crash, cancellation, instructions and model passed through);
    - `npm run smoke:codex` (opt-in) generates one real 16x16 sprite.
- [x] `m2-04` **First assets Run**: the human orders sprites and tiles, reviews them in a gallery and gets a pull request.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-01`, `m2-03`
  - Acceptance:
    - each Project has an Art Direction path (default `docs/ART_DIRECTION.md`) and an art folder (default `assets/art`), editable in the UI;
    - the Run form offers the Workflow; for `assets` it takes a list of Asset Requests (name, sprite or tile, description, size from 16x16, 18x18, 32x32 or custom);
    - a missing Art Direction opens an Escalation before anything is generated;
    - a Workflow gets a Runner and a model per Agent (Developer on Claude, Artist on Codex) instead of the single Runner and developer model m2-01 hands it;
    - the Artist (Codex) handles the Asset Requests one after the other, following the Art Direction; the Artist is given each Asset's target path (art folder / kind folder / kebab-case name `.png`) and writes the final Asset there itself; the Runner's raw images are kept in the Run Notes as a trace;
    - the Project's setup commands and Checks are skipped, and the Run takes a Project slot;
    - the Asset Gate shows each Asset at real size and magnified with crisp pixels, with a background colour tool beside the preview (UI grey by default, not saved);
    - the image route serves only the Assets recorded for that Run, never a path taken from the request (tested at the HTTP seam);
    - at the Asset Gate the human approves everything or abandons;
    - an `assets` Run waits at an Asset Gate, never a final Gate, so the developer-style reject with Feedback never applies to it;
    - a Gate decision refused for bad input (such as an empty Feedback) answers 400, not 409 (left by m2-02);
    - once approved: one commit, push, pull request, a Review Brief written by Forgequor (path, kind, size of each Asset), and the Run is Approved with no second Gate.
- [x] `m2-05` **Asset Checks**: broken files never reach the Asset Gate.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-04`
  - Acceptance:
    - each Asset is checked to be a readable PNG with an alpha channel, of the exact requested size, at the expected path;
    - a failing Asset goes back to the Artist with the reason, for at most 2 extra attempts, then an Escalation names the Asset and the failure;
    - an Asset Request with nothing written at its target path gets one more try, then an Escalation with the Artist's last message;
    - `npm run smoke:codex` also checks the file the Artist wrote in the working directory: a PNG with transparency at exactly 16x16 (today it only checks the raw image is a PNG);
    - an Asset Request has a fill flag, off by default, for any kind: when on, the Artist fills the whole square edge to edge, and any transparent pixel fails the Asset Checks; when off, the Artist may use transparency as it sees fit (found in the first real assets Run, where a ground tile came back mostly transparent);
    - the Asset Gate's text no longer says Assets are waiting once it is decided, and the Projects screen's Art Direction path field is wide enough to show the whole path;
    - colours outside the Art Direction palette (the `#RRGGBB` codes under its "Palette" heading) are shown as a warning on the Asset, never a failure; no palette, no warning.
- [x] `m2-06` **Per-Asset verdicts and Iterations**: only the Assets the human rejects are redone.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-04`, `m2-02`
  - Acceptance:
    - at the Asset Gate each pending Asset is approved, or rejected with its own required Feedback; the whole batch is submitted at once and a partial set is refused;
    - a new Iteration redoes only the rejected Assets, each with its Feedback and its rejected version as a reference image;
    - approved Assets are kept as they are;
    - the gallery shows each Asset's past versions and Feedback;
    - the Review Brief lists the Feedback that led to each Asset.
- [x] `m2-07` **Animation Strips**: the human can order animations, frames side by side in one image.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-05`
  - Acceptance:
    - an Asset Request can be an Animation Strip with a frame count; frames have the chosen size and sit side by side horizontally;
    - Animation Strips land in the `animations` kind folder;
    - the Asset Checks expect a width of frame width × frame count;
    - the gallery shows the strip and its frame count, and the Review Brief gives it.
    - in the gallery, an Asset's past versions are shown magnified like the current one, not only at real size, so they can be compared by eye (found in the real Feedback loop test).
- [x] `m2-08` **References, default size and safe replacement**: new art matches existing art, and nothing is overwritten by accident.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-04`
  - Acceptance:
    - reference images named in the Art Direction are always given to the Artist; an Art Direction without any works the same;
    - an Asset Request can name existing repository images as style references;
    - a `Default size: WxH` line in the Art Direction presets the size in the Run form;
    - an Asset Request can be marked as replacing an existing file;
    - starting a Run is refused, before anything is generated, when a file would be overwritten without that mark, when two Asset Requests would produce the same file, or when a reference does not exist;
    - the README documents the Art Direction contract (Palette heading, Default size line, reference images).
- [x] `m2-09` **Resilient, live assets Runs**: an `assets` Run survives limits and restarts, and shows its progress.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-04`
  - Acceptance:
    - an exhausted Codex Quota pauses the Run and resumes it like a `developer` Run, at the Asset it was on;
    - after a Forgequor restart, a running `assets` Run picks up at its current Asset, keeping the Assets already produced;
    - abandoning the Run kills the running Codex process group;
    - the Run detail shows progress live, Asset by Asset.
    - tests cover resuming a `developer` Run in the middle of a Feedback Iteration (after a Quota pause and after a restart), and a rejection racing an abandon (left untested by m2-02).
- [x] `m2-10` **Launch checks on fresh repository state**: what is validated at launch is what the Run will start from (found in the final real M2 test).
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-08`
  - Acceptance:
    - starting a Run fetches the Project's default branch before validating Asset Requests, so a reference or an existing file merged on GitHub since the last fetch is seen;
    - a file merged on GitHub since the last fetch can no longer be overwritten without the replace mark (tested: merge on the remote, then start a Run naming that file without the mark, and it is refused);
    - the Run form's list of repository PNGs and the Art Direction facts it shows come from the freshly fetched default branch;
    - a replacement's commit says it replaces (e.g. `feat(art): replace 1 asset`, or add and replace counted apart), and the Review Brief marks each replaced Asset;
    - the Asset Gate shows the image being replaced beside the new version, magnified alike, so they can be compared.
- [x] `m2-11` **Overwrite check when an assets Run really starts**: a Run that waited in the queue cannot overwrite art merged in the meantime.
  - Spec: `docs/specs/m2-assets.md`
  - Blocked by: `m2-10`
  - Acceptance:
    - when an `assets` Run starts (or restarts), after its worktree is made from the freshly fetched default branch, an Asset not marked as replacing whose target path already holds a file opens an Escalation naming that file, before anything is generated;
    - tested: start a Run that has to wait Queued, merge a file at one of its target paths on the remote meanwhile, free a slot; the Run escalates instead of overwriting;
    - an Asset marked as replacing still proceeds, and the Asset the Artist itself wrote in an earlier attempt of the same Run is never taken for existing art.

### M1 Walking skeleton (done 2026-11-26)

One **Project**, one **Run** going Developer (Claude) → **Checks** → pull request with **Review Brief** → final **Gate** in Forgequor. Worktree, branch and PR per Run (ADR 0001), Runners as local subprocesses (ADR 0002), PostgreSQL through Docker Compose (ADR 0003), minimal Vue UI.

- Spec: `docs/specs/m1-walking-skeleton.md`.

- [x] `m1-01` **Scaffold and Project registration**: one command brings Forgequor up, and the human registers a Project from the UI.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: none
  - Acceptance:
    - one start command brings up PostgreSQL (Docker Compose), applies migrations and serves API and UI;
    - startup reports a missing or unauthenticated `git`, `gh` or `claude`;
    - registering a local repo reads its GitHub remote and default branch;
    - registering a non-git folder, or one without a GitHub remote, is refused with a clear message;
    - Projects are listed in the UI;
    - the Forge core test harness runs against real PostgreSQL and temporary git repos.
- [x] `m1-02` **Claude Runner adapter**: a Step can be run through Claude Code headless behind the Runner seam.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: none
  - Acceptance:
    - runs `claude` headless in a given working directory with a fresh session per Step;
    - streams progress events, then returns succeeded, failed with an error, or Quota exhausted with its reset time;
    - the contract suite passes against a fake `claude` replaying success, error, Quota exhaustion, unreadable output and crash;
    - an opt-in smoke test, off by default, runs the real `claude` on a trivial task.
- [x] `m1-03` **First Run to the final Gate**: the human starts a Run, the Developer works in its own worktree, and the Run waits at the final Gate.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: `m1-01`, `m1-02`
  - Acceptance:
    - a Run starts from the UI (task, title, optional tracker reference);
    - each Run gets its own worktree and branch from the freshly fetched default branch;
    - the Project's default branch is refreshed from the remote at Run start, so a stale `origin/HEAD` is never used;
    - the Forge core test harness gains a bare remote, used to test the fetch (and the push in `m1-04`);
    - the Developer works there through the Claude Runner and commits, and Forgequor commits whatever is left;
    - the Run Notes folder is excluded from git without changing the Project;
    - the Run reaches a final Gate offering approve or abandon;
    - the Runs list, the Run detail (Steps, attempts, outcomes) and the "Waiting for you" screens work.
- [x] `m1-10` **Clean-ups from the first real Run**: small rough edges found running m1-03 for real, fixed before m1-04.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: none
  - Acceptance:
    - a `.env` file at the repo root, if present, sets Forgequor's settings, as `.env.example` says; without one, the defaults apply;
    - Projects with the same name can be told apart wherever one is picked (Run form, Runs filter), for example by showing their local path;
    - the Developer's headless session cannot use tools that wait for a human (such as asking a question), so it never stalls on one;
    - the README matches the result.
- [x] `m1-04` **Pull request and Review Brief**: an approved-ready Run has a pull request with its Review Brief on GitHub.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: `m1-03`
  - Acceptance:
    - the push is refused, and an Escalation opened, if a commit adds Run Notes;
    - the branch is pushed and a ready pull request opened through `gh`, with the task and a Run reference;
    - the Review Brief is posted as a comment, or a note says none was written;
    - the final Gate comes after the pull request, and the PR link shows in the UI;
    - an opt-in smoke test opens and closes a real PR on a sandbox repository.
- [x] `m1-05` **Checks with retry and Escalation**: broken work never reaches a pull request.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: `m1-03`
  - Acceptance:
    - a Project's ordered Check commands are editable in the UI;
    - Checks run in the worktree after the Developer and stop at the first failure;
    - a failure sends its output back to the Developer, for at most 2 extra attempts;
    - when the Checks still fail, an Escalation offering abandon only opens with the failing Check and its output;
    - every attempt's commands, exit statuses and outputs show in the Run detail;
    - a Project with no Checks skips them.
- [x] `m1-06` **Abandon anytime, merge and close detection**: Run states stay true to what happens on GitHub.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: `m1-04`
  - Acceptance:
    - a Run can be abandoned in any state before Merged;
    - abandoning closes the pull request if there is one, and keeps the branch and the worktree;
    - polling moves Approved Runs to Merged or Closed;
    - Merged, Closed and Abandoned Runs free their Project slot.
- [x] `m1-07` **Concurrency limit and queue**: the human can line up Runs without overloading a Project.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: `m1-06`
  - Acceptance:
    - each Project has a max concurrent Runs setting (default 2), editable in the UI;
    - a Run over the limit is Queued;
    - Queued Runs start automatically, in creation order, when a slot frees up;
    - a test shows that a Run becoming Merged, Closed or Abandoned frees its slot and starts the next Queued Run (left untested by m1-06).
- [x] `m1-08` **Quota pause, restart recovery, Runner failures**: no Run fails or gets stuck for a temporary reason.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: `m1-05`, `m1-06` (PR polling to resume on startup)
  - Acceptance:
    - when the Quota is exhausted, the Run goes Paused with its reset time and restarts its current Step after the reset;
    - on Forgequor startup, Running Runs restart their current Step, Approved Runs resume PR polling, and each Project starts the Queued Runs that fit its free slots (a Run Queued before a restart must not stay stuck);
    - a Runner failure opens an Escalation with the error;
    - a Step running longer than a configurable timeout has its Runner process killed and opens an Escalation saying so;
    - killing a timed-out Step or Check ends its whole process group, so no child process (such as a headless engine) survives it;
    - abandoning a Run while a Step or Check is running kills it the same way (today the Developer keeps running after m1-06's abandon).
- [x] `m1-09` **Live Step progress**: the human watches the Agent work in real time.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: `m1-03`
  - Acceptance:
    - the Run detail shows the running Step's events live through server-sent events;
    - the Run's state updates without a page reload.
- [x] `m1-11` **Dogfooding readiness**: Forgequor can run its own roadmap items as Runs, starting with M2.
  - Spec: `docs/specs/m1-walking-skeleton.md`
  - Blocked by: `m1-05`
  - Acceptance:
    - the Docker Compose project has a fixed name, so tests run from any checkout or Run worktree reuse the one PostgreSQL instead of starting a second one on the same port;
    - a Project declares ordered setup commands, editable in the UI like its Checks, that run in a new worktree before the Developer;
    - a failing setup command opens an Escalation with its output, and the Developer never starts;
    - the README shows how to register Forgequor itself: setup `npm ci` then `scripts/link-skills.sh`, Checks `npm run typecheck` then `npm test`;
    - a real Run on Forgequor itself, on a trivial task, gets through setup, Developer and Checks to a pull request.
