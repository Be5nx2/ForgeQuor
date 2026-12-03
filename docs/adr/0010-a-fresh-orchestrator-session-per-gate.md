# A fresh Orchestrator session per Gate

Supersedes the "one session for the Run" part of ADR 0009.

The **Orchestrator** answered every **Gate** of a **Run** in one resumed session, so that it remembered what it had approved and rejected. Measured on Runs 13 to 25, that cost about 0.66 $ per decision in API-equivalent terms, almost all of it cache writes: a resumed session re-sends its whole growing history, and once the prompt cache has expired (an hour after it was written) every decision writes that history again. Run 25 alone wrote 2.5M cache tokens for 47 messages. Each Gate now starts a fresh session from a self-contained briefing, which already carried the Directives, the Task, the Gate's evidence and the Run's material, and which now also lists the Orchestrator's earlier decisions in this Run (Gate kind, Step, decision, Feedback, a short reasoning). Within one Gate, the second try after an invalid answer resumes that Gate's own session, while its cache is warm.

We chose this over keeping the Run's session because what the Orchestrator needs from its past is its decisions and their reasons, which Forgequor already records, not the full transcript of the material it read. A resumed session also hid what a decision was based on, where a briefing states it. The cost is that the Orchestrator no longer remembers details of earlier Gates that its decisions do not carry; if decisions get worse, the briefing is the place to add what is missing.

At the same time the Orchestrator **Seat** defaults to Claude Sonnet (effort high) instead of Opus. Opus stays one Seat setting away, and no Gate kind picks its own model until the per-attempt **Consumption** shows where Opus would pay off.
