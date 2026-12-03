# Consumption per Step attempt

Source: the human's wish to cut Forgequor's use of the Claude Quota, grilled on 2026-12-02. Figures from the Step logs of Runs 13 to 25. Vocabulary: `GLOSSARY.md` (**Consumption** is new). Companion: `docs/specs/orchestrator-session-per-gate.md`, which acts on what this measures.

## Problem Statement

Forgequor drives Claude Code and Codex on the human's subscriptions, and a long Run can burn a good share of the Claude **Quota** in a few hours. The human sees the Quota fall, but not what used it. The only way to find out today is to read the raw Step logs in the database. Done by hand on Runs 13 to 25, that showed, in API-equivalent cost:
- the Developer and the Bugfixer at about 48 $, mostly cache reads from long sessions;
- the **Orchestrator** at about 28 $ for 43 decisions, almost all cache writes;
- Reviewer A on Opus at about 20 $ for 9 rounds.

Without that, the human cannot tell which **Seat**, **Step** or Run to change, nor check that a change helped.

Some of it is invisible even in the logs. The Run 25 Developer's first attempt was killed by the 60-minute Step timeout before the CLI printed its total, so nothing records what it cost.

## Solution

Every Step attempt records its **Consumption**: input, output, cache write and cache read tokens, plus the cost in dollars when the **Runner** states one. That includes the Orchestrator's decisions, which are Step attempts too.

- **Run detail, per attempt.** Each attempt's tab shows its Consumption on one line.
- **Run detail, per Run.** The header shows the Run's total, per Runner, since Claude Code and Codex draw on separate Quotas.
- **Killed attempts.** An attempt killed before the Runner reported its total still shows the tokens counted from the messages it wrote, marked as partial, with no cost.
- **Earlier attempts.** Attempts recorded before this change get their Consumption computed once from their stored logs, so Runs 13 to 25 show theirs.

## User Stories

1. As the human, I want each Step attempt to show the tokens it used, so that I see which Agent uses my Quota.
2. As the human, I want each Claude Code attempt to show its cost in dollars as the CLI reports it, so that I can compare attempts with one number.
3. As the human, I want the four token counts kept apart (input, output, cache write, cache read), so that I can tell a long session re-reading its cache from one rewriting it.
4. As the human, I want an attempt killed by the Step timeout to still show what it used, so that the most expensive attempts are not the invisible ones.
5. As the human, I want such an attempt marked as partial and without a cost, so that I do not read a lower bound as the real figure.
6. As the human, I want an attempt that failed, was refused or was abandoned to show its Consumption like any other, so that wasted work is counted.
7. As the human, I want each Orchestrator decision to show its Consumption, so that I can judge what Autopilot costs.
8. As the human, I want a Codex attempt to show its tokens on the same four counts, so that the two Runners read alike.
9. As the human, I want a Codex attempt to show no cost, so that I do not mistake it for free or for a Claude cost.
10. As the human, I want the Run's total split per Runner, so that I know how much of each Quota the Run took.
11. As the human, I want the Run's total to count every attempt of the Run, Orchestrator included, across all Iterations, so that it is the Run's real cost.
12. As the human, I want the Run's total to say when it includes partial attempts, so that I know it is a lower bound.
13. As the human, I want the attempts recorded before this change to show their Consumption too, so that I can compare past Runs with the next ones.
14. As the human, I want an attempt whose log holds nothing to count to show no Consumption rather than zeros, so that unknown does not read as free.
15. As the human, I want the duo Review's tab to show each Reviewer's and the Consolidator's Consumption, so that I see which of them costs most.
16. As the human, I want large counts shortened (`154k`, `1.2M`), so that the line stays readable.
17. As a maintainer, I want the Consumption parsed by the Runner that produced the log, so that the Forge core never reads a CLI's format.

## Implementation Decisions

- **Consumption type.** A **Consumption** value: four token counts (input, output, cache write, cache read), a cost in dollars or null, and a partial flag. Counts follow Claude Code's meaning: input excludes cached tokens.
- **The Runner reports it.** A Step's result gains an optional Consumption, absent when the log holds nothing to count. Each Runner module exposes a pure function that reads a Consumption from an attempt's log lines. The live run uses it and so does the backfill, so both always agree.
- **Claude Code.**
  - When the `result` line is there, its `usage` and `total_cost_usd` are the Consumption.
  - When it is missing (killed, crashed), the Consumption sums the `usage` of the `assistant` lines, keeping the last line of each `message.id`, since every content block repeats its message's usage. It is marked partial, with no cost. Output is then a lower bound, because the stream's usage is written before the message ends.
- **Codex.**
  - The Consumption sums the `usage` of every `turn.completed` line: input = `input_tokens − cached_input_tokens`, cache read = `cached_input_tokens`, cache write = `cache_write_input_tokens`, output = `output_tokens` (reasoning included). No cost.
  - An attempt killed before any `turn.completed` has no Consumption.
- **Storage.**
  - A migration adds nullable columns to `step_attempts`: the four token counts, the cost, and the partial flag.
  - Finishing an attempt stores the result's Consumption with the rest of the result, whatever the status.
  - Nothing is written while the attempt runs.
- **Orchestrator decisions** are already Step attempts, so they are covered by the same columns. Nothing is added to the Gate's record.
- **Backfill.**
  - At startup after the migrations, every finished attempt whose log was never read for its Consumption gets it from its Runner's parser.
  - Each attempt carries a flag saying its log was read: set when it finishes, and by the backfill even when there is nothing to count. So no attempt is scanned twice.
  - A log it cannot read leaves that attempt without Consumption.
- **API.**
  - The Run detail's attempts carry their Consumption.
  - The front sums the Run's total per Runner from those attempts, since the Run detail already carries every one: token sums, a cost sum over the attempts that have one, and whether any attempt counted is partial.
- **Front.**
  - The Run detail's front logic formats one line per attempt (`in 2 · out 1.2k · cache write 3.6k · cache read 154k · $0.14`, with "partial" and no cost when partial). It shows the per-Runner total in the header.
  - An attempt with no Consumption shows nothing.

## Testing Decisions

- **What makes a good test.** It drives the public seam with real-shaped CLI output and checks what the human would see or what is stored. It never checks which helper was called.
- **Runner seam.**
  - The Claude and Codex Runner tests feed recorded stream lines through the fake CLI they already use, then assert the result's Consumption.
  - Cases: a `result` line; a killed run with repeated `assistant` lines for one `message.id` (partial, no cost); Codex with cached input; nothing to count.
  - The pure parsers are the same functions, so those tests cover the backfill's parsing.
- **Forge seam.** A Step executor test checks that a finished attempt, including one killed by the timeout, stores its Consumption. The fake Runner returns one.
- **Store seam.**
  - A backfill test seeds attempts with Claude and Codex logs and no Consumption, runs the backfill, and checks the stored values.
  - A second run changes nothing.
- **HTTP seam.** A route test checks the Run detail's attempts and per-Runner total.
- **Front logic.** `runDetail` / `attemptSummary` tests format a full, a partial and a Codex Consumption, and the per-Runner total.
- **Prior art.** `tests/runner/claude.test.ts` and `codex.test.ts` (stream parsing), `tests/forge/step-executor.test.ts`, `tests/web/attemptSummary.test.ts`. Checked in a browser on Run #25.

## Out of Scope

- A price table to estimate the cost of partial attempts or of Codex attempts.
- A live counter while an attempt runs.
- A breakdown by Step or Seat in the Run total, and Consumption across Runs (a dashboard).
- Acting on the figures: the Orchestrator session (see the companion spec), Reviewer A on Sonnet, Developer context hygiene, pausing a Run on a Quota hit inside a Step.

## Further Notes

- Claude Code's cache entries live for an hour (`ephemeral_1h` in the usage). That matters when reading the Orchestrator's cache writes.
- The cost is the CLI's API-equivalent figure. On a subscription it is a proxy for the Quota, not money spent.
