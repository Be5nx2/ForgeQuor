# Forgequor

Forgequor orchestrates a team of AI **Agents** that design, build and review changes to game projects, with a human supervising at chosen points.

## Work

**Project**:
A git repository Forgequor works on, usually a game, possibly Forgequor itself.
_Avoid_: Repo, target, workspace

**Workflow**:
A reusable, versioned definition of the graph of **Steps** (sequential or in parallel, with loops back on rejection) that turns a task into a reviewed change; a **Run** keeps the version it started with.
_Avoid_: Pipeline, process, template

**Run**:
One execution of a **Workflow** on one task of a **Project**, isolated in its own worktree, branch and pull request.
_Avoid_: Job, execution, pipeline run

**Step**:
One stage of a **Workflow**, of one of a fixed set of kinds: an **Agent**'s work, **Checks**, a **Gate** for the human, or publishing the pull request.
_Avoid_: Stage, phase, task

**Gate**:
A **Step** where the **Run** waits for the human, who answers, approves or rejects before it continues. On **Autopilot**, the **Orchestrator** answers in the human's place, except for the Gates the human kept.
_Avoid_: Checkpoint, approval, human-in-the-loop

**Escalation**:
A **Gate** a **Run** opens on its own when it cannot go on (attempt limit reached, **Runner** failure, **Check** failing repeatedly), stating why. The human can retry the failed **Step**, go back to an earlier done one (each with **Feedback**), or abandon the **Run**.
_Avoid_: Error, alert, failure

**Conversation Gate**:
A **Gate** where the human and an **Agent** (the Griller) exchange questions and answers in one ongoing session, until the **Agent** says it has covered everything and the human agrees.
_Avoid_: Chat, interview step, Q&A

**Spec Gate**:
The **Gate** where the human reads the spec the Spec Writer wrote, rendered, and approves it or rejects it with **Feedback** so the Spec Writer redoes it.
_Avoid_: Spec review, plan Gate

**Feedback**:
The human's written reason for rejecting a **Gate**, or one **Asset** at an **Asset Gate**, handed to the **Step** the **Run** goes back to.
_Avoid_: Comment, review notes

**Deliverable**:
Anything a **Run** commits into its pull request: code, assets, the spec, the **Project**'s own ADRs.
_Avoid_: Output, artefact, result

**Run Notes**:
The working files **Agents** leave for each other during a **Run** (grilling transcript, asset prompts, inter-Step reviews); never committed, kept in the **Run**'s **Archive**.
_Avoid_: Agent files, scratch files, handoff files

**Check**:
A command a **Project** declares to validate a **Run**'s **Deliverables** automatically; a **Run** cannot reach its final **Gate** while a **Check** fails.
_Avoid_: Test, CI, validation

**Quick Check**:
A command a **Project** declares to run instead of its **Checks** when the change touches none of its **Wide Paths**, such as only the tests the change can break; it gets the **Run**'s base as `FORGEQUOR_BASE_REF`. A **Project** without any always runs its **Checks**.
_Avoid_: Fast check, smoke test, affected tests

**Wide Path**:
A file or folder of a **Project**'s repository whose change can break more than the tests that import it (a migration, a Workflow YAML, a test harness, a dependency list): a change touching one runs the **Checks** instead of the **Quick Checks**.
_Avoid_: Core path, risky path, critical file

**Setup**:
A command a **Project** declares to prepare a **Run**'s new worktree (installing dependencies, linking skills) before the **Developer** starts; a failing one opens an **Escalation** and the **Developer** never starts.
_Avoid_: Bootstrap, install step, init

**Implementation Plan**:
The Architect's note, in the **Run Notes**, of how the change will be built: the modules it touches, where it will be tested, and the order of small steps the Developer follows.
_Avoid_: Design doc, technical spec, plan

**Review**:
A Reviewer's findings on a **Run**'s change, against the **Project**'s standards and the **Run**'s spec, ending in pass or changes requested.
_Avoid_: Verdict (that is one **Asset**'s decision at an **Asset Gate**), code review report

**Round**:
One pass of a **Run**'s review within an **Iteration**: its Reviews and the one the **Run** acts on. The first round of an **Iteration** reads the whole change; a follow-up round starts from the previous round's Review, checks its findings and reads in full what changed since the commit it read.
_Avoid_: Review cycle, pass

**Review Brief**:
The comment a **Run** posts on its pull request for the final **Gate**: what the change does, where to look closely, and what to test.
_Avoid_: PR summary, PR description, review comment

**Archive**:
What remains of a **Run** once it is **Archived**: its **Run Notes** (the text ones, copied into the database before the worktree is removed; binary files and files over 1 MB are not kept), reviews, **Gates**, transcripts, attempts and metadata, kept for a limited time. Its worktree and local branch are gone.
_Avoid_: Backup, snapshot

**Iteration**:
One pass through the produce → review loop within a **Run**; a **Run** may take several before its final **Gate**.
_Avoid_: Retry, attempt, cycle

## Run lifecycle

A **Run** moves Queued → Running ⇄ Waiting / Paused → Approved → Merged, Closed or Abandoned, then marked Archived. An Approved **Run** goes back to Running when asked to rebase.

**Queued**: created, waiting for a free slot on its **Project**.

**Running**: an **Agent** is performing one of its **Steps**.

**Waiting**: stopped at a **Gate** until the human answers.

**Paused**: stopped because a **Runner**'s **Quota** is exhausted; resumes on its own when the window reopens.

**Approved**: final **Gate** accepted; its pull request awaits the human's merge. It no longer holds its **Project**'s slot, and it stays on the **merge list** until merged, closed or abandoned.

**Merge list**: the "Waiting for your merge" list under "Waiting for you": every Approved **Run** of every **Project**, with its pull request.

**Merged** / **Closed**: its pull request was merged, or closed without merging.

**Abandoned**: stopped for good by the human before its pull request was merged.

**Archived**: a mark on a finished **Run**, not a state. Right after a **Run** is Merged, Closed or Abandoned, its worktree and local branch are removed and it gets an archived-at time; it keeps the state it ended in. An Abandoned **Run**, or one whose pull request was closed unmerged, also loses its remote branch. An Approved **Run** is never Archived.

## Team

**Agent**:
A specialised role (Griller, Spec Writer, Architect, Artist, Developer, Reviewer, Consolidator) that performs **Steps** using **Skills** through the **Runner** it is assigned.
_Avoid_: Bot, worker, assistant

**Runner**:
The AI tool that actually executes an **Agent**'s work, such as Claude Code or Codex, set to one of its models.
_Avoid_: Provider, backend, engine

**Seat**:
The place where one **Agent**'s **Runner**, model and **Effort** are set (`developer`, `reviewer-a`, `reviewer-b`, `artist`...), by default, on the Team page or through an environment variable. A seat whose **Runner** cannot be started opens an **Escalation** naming it when a **Step** needs it.
_Avoid_: Slot, assignment

**Effort**:
A **Seat**'s setting for how hard its **Runner**'s model reasons, one of the Runner's own levels (Claude Code's `--effort`, Codex's reasoning effort); left empty, the Runner applies its own default. Recorded on each **Step** attempt. No scale is shared between Runners.
_Avoid_: Reasoning level, thinking budget, intensity

**Runner Catalog**:
What each **Runner**'s CLI says it offers (its models and the **Effort** levels each accepts), read once when Forgequor starts; a built-in list stands in, and is flagged, when a CLI cannot be read.
_Avoid_: Model list, capabilities

**Consolidator**:
The **Agent** that merges two Reviewers' reviews into one and checks each remark against the code; a disagreement it cannot settle opens a **Gate** carrying its recommendation.
_Avoid_: Merger, aggregator, judge

**Quota**:
The share of a **Runner**'s subscription usage limits still available in its rolling windows (five-hour and weekly).
_Avoid_: Credits, rate limit, usage

**Quota Reading**:
What Forgequor last learned about one **Runner**'s **Quota**: for each window (five-hour, weekly) the percent used and the reset time, either possibly unknown; whether it is exhausted; and when it was read. A reading that knows nothing is "unknown".
_Avoid_: Quota status, usage snapshot

**Consumption**:
What one **Step** attempt used of its **Runner**: input, output, cache write and cache read tokens, and the cost in dollars when the Runner states one (Claude Code does, Codex does not). It is partial when the attempt was killed before the Runner reported its total: the tokens are then counted from the messages it had written, and the cost is unknown. A **Run**'s Consumption is the sum of its attempts', per **Runner**, since each Runner draws on its own **Quota**.
_Avoid_: Usage (that word belongs to the **Quota**), spend, cost alone

**Skill**:
A packaged set of instructions an **Agent** follows for one kind of work.
_Avoid_: Prompt, command, recipe

**Skill Pack**:
A named group of **Skills** for one audience (shared, godot, forgequor); every **Run** gets the shared pack, a **Project** picks any others its **Agents** use, and its own **Skills** win over a pack's.
_Avoid_: Skill set, bundle, plugin

**Role Guide**:
A file of the **Project** that one **Agent** follows on top of its own instructions (an agent file, a review method), named for that **Agent** in `forgequor/roles.yaml`; Forgequor's own instructions win where they disagree.
_Avoid_: Agent file, persona, role prompt

**Artist**:
The **Agent** that produces game art assets from prompts settled during spec grilling, following the **Project**'s **Art Direction**.
_Avoid_: Graphiste, designer, illustrator

**Asset**:
One piece of game art an **Artist** delivers as a **Deliverable**: a sprite, a tile or an **Animation Strip**, in pixel art at the size it was asked for.
_Avoid_: Image, picture, graphic, resource

**Animation Strip**:
An **Asset** holding the frames of one animation side by side in a single image.
_Avoid_: Sprite sheet, spritesheet, animation file

**Asset Request**:
The human's description of one **Asset** to produce (name, what it shows, its size); the **Artist** turns it into a prompt.
_Avoid_: Prompt, asset spec, brief

**Asset Check**:
An automatic validation of one **Asset** against its **Asset Request** before the **Asset Gate** (format, size, place); a failure sends it back to the **Artist**, while colours outside the **Art Direction**'s palette only warn.
_Avoid_: Asset test, lint, Check (a **Check** is a command the **Project** declares)

**Asset Gate**:
The **Gate** where the human approves each **Asset** of a batch, or rejects it with its own **Feedback** so the **Artist** redoes only the rejected ones.
_Avoid_: Art review, gallery gate

**Verdict**:
The human's decision on one **Asset** at an **Asset Gate**: approve, or reject with its own **Feedback**. The Gate takes one for every **Asset** waiting for one, all at once.
_Avoid_: Review, vote

**Style Reference**:
An existing image of the **Project** shown to the **Artist** so new **Assets** match it: those the **Art Direction** names are always given, and an **Asset Request** can name more.
_Avoid_: Mood board, inspiration

**Asset Version**:
What the **Artist** delivered for an **Asset** in one **Iteration** (its last attempt that passed the **Asset Checks**), kept so the human can look at past versions beside the **Feedback** each got.
_Avoid_: Revision, draft

**Replaced Art**:
The existing image an **Asset Request** marked to replace. It is set aside in the **Run Notes**, handed to the **Artist** as a **Style Reference**, and shown beside the new **Asset Version** at the **Asset Gate**; the commit and the **Review Brief** say the **Asset** replaces it.
_Avoid_: Old asset, previous art

**Art Direction**:
The document inside a game **Project** that fixes its visual style (palette, resolution, sprite sizes) for the **Artist**.
_Avoid_: Style guide, art bible

## Autopilot

**Autopilot**:
A setting of one **Run**, chosen at launch and frozen with it, under which an **Orchestrator** answers the Run's **Gates** instead of the human. It never abandons a Run, never merges the final pull request and never changes the **Workflow**. The human can end it for the rest of the Run with Take over.
_Avoid_: Auto mode, unattended Run, headless Run

**Orchestrator**:
The **Seat** (Claude Opus by default) that answers **Gates** on **Autopilot**, in one session kept for the whole **Run**. It reads what the other **Agents** produced, may change nothing, and answers only through a **Delegated Decision**.
_Avoid_: Conductor (that is the **Agent** that would choose and launch **Runs**), supervisor, auto-approver

**Delegated Decision**:
A **Gate** decision made by the **Orchestrator**, recorded with its choice, its **Feedback** and its written reasoning, and validated by the **Gate** exactly like a human's.
_Avoid_: Auto-approval, bot decision

**Hand-back**:
An **Orchestrator** giving a **Gate** back to the human, with its reason and recommendation, because it has no logical recommendation on a complex question, a cap was reached, it failed or answered invalidly twice, or it thinks the **Run** should be abandoned. The Gate then opens as usual and **Autopilot** stays on for the next ones.
_Avoid_: Escalation (that is the **Run** failing, not the judge)

**Directives**:
The free text given at launch that speaks for the human to the **Orchestrator**: taste, constraints, what is not negotiable, what to ask about. Frozen with the **Run**.
_Avoid_: Prompt, instructions (those belong to an **Agent**)

**Combine Run**:
A **Run** of the built-in `combine` **Workflow**: it squashes several existing branches, picked in order at launch, into one new branch, one commit per branch (titled from each branch's open pull request, else written by the **Combiner**), then runs the usual **Checks**, Review, pull request and final **Gate**. Closing the combined branches' pull requests is left to the human.
_Avoid_: Merge Run, batch, octopus merge

**Combiner**:
The **Agent** (on the Developer's seat) a **Combine Run** calls when a squash conflicts or a branch has no pull request to take its commit message from; a conflict it leaves unresolved opens an **Escalation** naming the branch and the files.
_Avoid_: Merger, conflict resolver

**Main branch**:
A **Project** setting: the branch a **Run** starts from when no **Base branch** is picked, and the one New Run reads by default. Read from the remote when the **Project** is registered, then changed only by the human (checked against the remote); Forgequor never follows the remote's default branch on its own.
_Avoid_: Default branch (the remote's own notion), trunk

**Base branch**:
The branch a **Run** starts from and whose pull request targets it; the **Project**'s **Main branch** unless the human picks another at launch. The final pull request is always merged by the human, whatever the Base branch.
_Avoid_: Target branch, parent branch

## Tracking

**Sprint**:
A time box in a game **Project**'s own tracker (Codecks calls it a "run"); unrelated to a **Run**.
_Avoid_: Run (in this sense), iteration

## Dogfooding

**Dogfood Note**:
A short remark the human records while using Forgequor itself: a feedback or an idea about a **Workflow**, a feature or the display, kept with the tab and the **Run** or **Project** in view. Its text is never edited and it is never deleted; only its status changes. Not the **Feedback** of a **Gate** or an **Asset**.
_Avoid_: Feedback, ticket, comment

**Dogfood Inbox**:
The place where **Dogfood Notes** wait to be reviewed: counted while new, kept once triaged or dismissed.
_Avoid_: Backlog, issue tracker

**Dogfood Export**:
The single Markdown file produced from a selection of **Dogfood Notes**, to be analysed and turned into roadmap items. Exporting changes no note's status.
_Avoid_: Report, dump
