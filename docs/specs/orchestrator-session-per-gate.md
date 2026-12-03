# One Orchestrator session per Gate

Source: the human's wish to cut Forgequor's use of the Claude Quota, grilled on 2026-12-02. Decision recorded in `docs/adr/0010-a-fresh-orchestrator-session-per-gate.md`, which supersedes the "one session for the Run" part of ADR 0009 and of `docs/specs/autopilot.md`. Measured with `docs/specs/step-consumption.md`.

## Problem Statement

On **Autopilot**, the **Orchestrator** answers each **Gate** in one Claude session resumed for the whole **Run**. Each decision sends the whole conversation so far: every briefing, every file the Orchestrator read, every answer.

Claude's prompt cache keeps that history for an hour. Gates are often further apart than that, so a decision writes the growing history to the cache again.

On Runs 13 to 25 the Orchestrator cost about 28 $ in API-equivalent terms for 43 decisions, about 0.66 $ each, almost all of it cache writes. Run 25 alone wrote 2.5M cache tokens for 47 messages. The human pays with Quota for a memory that is mostly the material of earlier Gates, which the current Gate does not need. The Orchestrator also defaults to Opus, the most expensive model.

## Solution

- **A fresh session per Gate.** Each Gate the Orchestrator answers starts a fresh session from a self-contained briefing. The briefing already carries the Directives, the Run's Task, the Gate's evidence and material, the caps, and the choices.
- **Earlier decisions travel in the briefing.** It now also lists the decisions the Orchestrator took earlier in this Run: Gate kind, Step, decision, Feedback, and a short reasoning. So the Orchestrator still knows what it approved and rejected, and why.
- **Invalid answers.** When an answer is invalid, the second try resumes that Gate's own session while its cache is warm.
- **Sonnet by default.** The Orchestrator **Seat** now defaults to Claude Sonnet, effort high. Opus stays available by changing the Seat.

## User Stories

1. As the human, I want each delegated decision to start from a fresh session, so that it does not pay for the history of every earlier Gate.
2. As the human, I want the Orchestrator told what it decided earlier in the Run, so that it does not contradict itself or repeat a rejection it already made.
3. As the human, I want each earlier decision summarised with its Gate kind, Step, decision, Feedback and reasoning, so that it knows why it decided, not only what.
4. As the human, I want long reasonings shortened in that list, so that the briefing stays small on a long Run.
5. As the human, I want the first decision of a Run to say it has no earlier decisions, so that the briefing reads the same at every Gate.
6. As the human, I want the Orchestrator's second try after an invalid answer to continue the same Gate's session, so that it sees what it got wrong at little cost.
7. As the human, I want a Conversation Gate answered round after round to work as before, so that the grilling still converges.
8. As the human, I want the Orchestrator Seat to default to Sonnet with high effort, so that delegated decisions cost less of my Quota.
9. As the human, I want to keep Opus for the Orchestrator by setting its Seat, so that I can choose quality over Quota when I want to.
10. As the human, I want a Run already on Autopilot to carry on after the upgrade, so that nothing stops when Forgequor restarts.
11. As the human, I want the Run detail to keep showing each decision's attempt and its Consumption, so that I can compare the cost before and after.
12. As a maintainer, I want one way to start the Orchestrator, with no "session lost" path, so that there is less to get wrong.

## Implementation Decisions

- **Starting a Gate.** The Orchestrator module asks for each Gate in a new session (`start`). Only the retry after an invalid answer within the same Gate resumes the session id that the Gate's first try returned. The id is kept in memory for that Gate and never stored.
- **The briefing.**
  - It gains an "Earlier decisions in this Run" block. It is built from the Gates the Orchestrator decided in this Run, read from the Gate records as the "session lost" seed already does.
  - Each reasoning is cut to about 500 characters. The block says "(none yet)" when empty.
  - The rest of the briefing is unchanged.
- **The "session lost" path goes away.** There is no Run session left to lose. A failed resume during the invalid-answer retry falls back to a fresh session with the same briefing and the correction.
- **Storage.**
  - A migration drops the Run's stored Orchestrator session.
  - Runs on Autopilot at upgrade time start a fresh session at their next Gate.
- **Default Seat.** The Orchestrator Seat defaults to Sonnet, effort high. Seat settings the human already saved are kept.
- **Gate kinds.** No Gate kind picks its own model. A per-Gate-kind model is revisited once the Consumption figures show where Opus pays off.
- **Glossary.** In this item's PR, the **Orchestrator** entry loses "Claude Opus by default" and "one session kept for the whole Run".

## Testing Decisions

- **What makes a good test.** It drives the Orchestrator through a Gate with the fake Runner's Orchestrator script, then asserts what the Runner was asked (session, prompt) and what was decided. Never internal helpers.
- **Fresh sessions.**
  - Two Gates in a Run each start a fresh session.
  - The second Gate's prompt lists the first decision, with its Feedback and a shortened reasoning. The first Gate's prompt says none yet.
- **Invalid answer.** The retry resumes the session of its own Gate. A lost session on that retry starts fresh with the same briefing.
- **Upgrade.** A Run that had a stored session (fixture inserted before the migration's effect) asks fresh at its next Gate.
- **Seats.** The default Orchestrator Seat resolves to Sonnet, effort high. A saved Opus setting is kept.
- **Prior art.** `tests/forge/autopilot.test.ts`, `autopilot-conversation.test.ts`, `orchestrator-decision.test.ts`, `tests/forge/team.test.ts` / `run-seats.test.ts`.

## Out of Scope

- A model per Gate kind (Opus for the final Gate, for example).
- Changing what the briefing carries beyond the earlier decisions.
- The Griller's Conversation session, which stays one session per Conversation.
- Reviewer A on Sonnet, Developer context hygiene, pausing a Run on a Quota hit inside a Step.

## Further Notes

- **How to judge the change.** Compare the Orchestrator attempts' Consumption on the next Autopilot Run with Run 25's. A decision should write about one briefing's worth of cache, not the Run's history.
- **If decisions get worse.** Look at what was missing from the briefing before going back to a long session.
