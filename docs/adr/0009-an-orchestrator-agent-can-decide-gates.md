# An Orchestrator Agent can decide Gates

A **Gate** was where a **Run** waits for the human. A **Run** launched on **Autopilot** has an **Orchestrator** answer its Gates instead: a read-only **Agent** on its own **Seat**, kept as one session for the Run, that returns a structured **Delegated Decision** which the Gate validates and Forgequor executes exactly like a human's. Who may answer is a property of the Run, frozen at launch, not of the **Workflow**: Gate kinds stay coded Step types (ADR 0007), and a Workflow written for the human works unchanged on Autopilot.

We chose this over a Workflow with no Gates because the Gates are where the work is judged: removing them removes the judgement, and an Escalation would still call the human back. We chose it over letting the Orchestrator act freely (merge, abandon, edit files) because anything it can do is something the human could do through the interface, validated by the same code, which keeps its worst case bounded.

Three things stay with the human whatever the Orchestrator thinks: abandoning a Run, merging the final pull request, and ending Autopilot (Take over). Its power is capped (3 delegated rejections per Gate Step, 6 conversation turns by default) and it hands a Gate back instead of guessing when it has no logical recommendation.

## Considered Options

- **A delegated decider behind the existing Gates, chosen per Run (chosen).**
- **A Workflow variant with no Gate Steps.** Simple, but nothing judges the work, and failures still call the human back.
- **A Gate kind "orchestrator" inside the Workflow YAML.** Puts the choice in every Workflow and cannot be switched per Run.
- **An autonomous Orchestrator that can merge and abandon.** Faster, but a wrong judgement would reach the human's branches or destroy a Run with no recourse.

## Consequences

- The Gate's record gains who decided and why. Existing decisions read as human.
- Notifications follow the human's attention: none for a delegated Gate, one for a Hand-back, an Escalation handed back, or a Run Approved.
- The Orchestrator and the Agents it judges share a model family, and no Verifier runs the real app, so the human's merge is the last safety net.
