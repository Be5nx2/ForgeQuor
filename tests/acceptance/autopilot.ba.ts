import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Project, Run, RunDetail } from "../../src/forge/types.js";
import {
  BA_DB,
  cloneSandbox,
  getRun,
  gh,
  ok,
  openGate,
  prState,
  pushToSandbox,
  registerProject,
  resetDatabase,
  sandboxRepo,
  STAMP,
  startApp,
  waitFor,
  FatalWait,
  type App,
} from "./harness.js";

/**
 * Autopilot, end to end, for real (opt-in: BA_AUTOPILOT=1, it spends Opus Quota on the Orchestrator): a `bugfix` Run
 * launched with the Autopilot flag against the sandbox repository reaches Approved with no human decision, and the
 * Orchestrator's Delegated Decisions can be read back in the Run detail. Every other Claude seat runs on the cheap model
 * (BA_MODEL); the Orchestrator keeps its real default, Claude `opus` (BA_ORCHESTRATOR_MODEL changes it).
 */

const T = (minutes: number) => minutes * 60_000;
const buggy = `ba/sum-${STAMP}.sh`;
const enabled = process.env.BA_AUTOPILOT === "1";

let app: App;
let pusher: string;

beforeAll(async () => {
  if (!enabled) return;
  sandboxRepo();
  await resetDatabase(BA_DB);
  pusher = cloneSandbox("autopilot-pusher");
  pushToSandbox(pusher, `chore(ba): a buggy script for the Autopilot BA ${STAMP}`, { [buggy]: '#!/bin/sh\n# Prints the sum of its two arguments.\necho $(($1 - $2))\n' });
  app = await startApp();
}, T(5));

afterAll(async () => {
  if (!enabled) return;
  if (pusher) pushToSandbox(pusher, `chore(ba): remove the buggy script of the Autopilot BA ${STAMP}`, { [buggy]: null });
  await app?.stop();
  if (process.env.BA_SHOW_LOG) console.log(app?.log.join(""));
}, T(2));

/** Waits until the Run is Approved (or ends elsewhere). A Gate left open for the human, or an Escalation, fails the scenario at once. */
async function untilApproved(id: number): Promise<RunDetail> {
  return waitFor(`Run ${id} Approved on Autopilot`, T(40), async () => {
    const run = await getRun(id);
    if (run.state === "approved") return run;
    if (["abandoned", "closed", "merged"].includes(run.state)) throw new FatalWait(`Run ${id} is ${run.state}, expected approved`);
    if (run.state === "waiting") {
      const gate = openGate(run)!;
      if (gate.kind === "escalation") throw new FatalWait(`Run ${id} escalated: ${gate.reason}\n${gate.evidence ?? ""}`);
      // A Gate the Orchestrator handed back is the human's: this scenario has no human, so it ends here with the reason.
      if (gate.handedBack) throw new FatalWait(`Run ${id}: the Orchestrator handed the ${gate.kind} Gate back (${gate.handedBack.reason}): ${gate.handedBack.recommendation ?? ""}`);
    }
    return null;
  });
}

describe.skipIf(!enabled).sequential("autopilot: a bugfix Run reaches Approved with no human decision", () => {
  let project: Project;
  let run: Run;
  let detail: RunDetail;

  it("is launched on Autopilot with Directives, the real Orchestrator Seat and no human Gate kept", async () => {
    project = await registerProject(cloneSandbox("autopilot"), { checks: [`test "$(sh ${buggy} 2 3)" = 5`], max: 1 });
    run = await ok<Run>("POST", "/api/runs", {
      projectId: project.id,
      workflow: "bugfix",
      title: `BA ${STAMP} autopilot bugfix`,
      task: `Bug: \`sh ${buggy} 2 3\` prints -1, it should print 5 (the sum of its two arguments). Reproduce it with a failing test, then fix it.`,
      autopilot: { enabled: true, directives: "This is an automated acceptance test. Approve a fix that is small, correct and tested; do not ask the human anything." },
    });
    expect(run.autopilot).toMatchObject({ keepHuman: [], maxRejections: 3, maxTurns: 6 });
    expect(run.autopilot?.directives).toContain("acceptance test");
    const team = await ok<any>("GET", "/api/team");
    expect(team.seats.find((s: any) => s.seat === "orchestrator")).toBeTruthy();
  });

  it("reaches Approved with the pull request waiting for the human's merge", async () => {
    detail = await untilApproved(run.id);
    expect(detail.state).toBe("approved");
    expect(detail.prNumber).toBeTruthy();
    expect(prState(detail.prNumber!)).toBe("OPEN");
    expect(detail.takenOverAt).toBeNull();
    const files = gh("pr", "view", String(detail.prNumber), "-R", sandboxRepo(), "--json", "files", "-q", ".files[].path").split("\n");
    expect(files).toContain(buggy);
  });

  it("shows its Delegated Decisions in the Run detail, signed and reasoned, with no human decision", async () => {
    const decided = detail.gates.filter((g) => g.decidedAt);
    expect(decided.length).toBeGreaterThan(0);
    expect(decided.every((g) => g.decidedBy === "orchestrator"), "a Gate was decided by the human").toBe(true);
    const final = decided.find((g) => g.kind === "final")!;
    expect(final.decision).toBe("approve");
    expect(final.reasoning?.trim().length).toBeGreaterThan(0);
    expect(detail.gates.some((g) => !g.decidedAt)).toBe(false);
    // Nothing was abandoned or handed back, and each Orchestrator call is an attempt with its Seat's Runner, model and effort.
    expect(detail.gates.some((g) => g.decision === "abandon" || g.handedBack)).toBe(false);
    const calls = detail.attempts.filter((a) => a.step === "orchestrator");
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0]).toMatchObject({ runner: "claude", status: "succeeded" });
    expect(calls[0]!.model).toBe(process.env.BA_ORCHESTRATOR_MODEL ?? "opus");
  });

  it("leaves the pull request to the human: the BA closes it by abandoning", async () => {
    await ok("POST", `/api/runs/${run.id}/abandon`);
    await waitFor("pull request closed", 60_000, async () => (prState(detail.prNumber!) === "CLOSED" ? true : null));
  });
});
