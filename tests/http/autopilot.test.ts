import { afterEach, describe, expect, it } from "vitest";
import { InvalidAutopilotError, RunNotFoundError, RunStateError, type Forge } from "../../src/forge/forge.js";
import { createServer } from "../../src/http/server.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function serve(forge: Partial<Forge>) {
  const app = await createServer({ forge: forge as Forge, tools: [] });
  close = () => app.close();
  return app.listen({ port: 0, host: "127.0.0.1" });
}
const post = (address: string, body: unknown) => fetch(`${address}/api/runs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("POST /api/runs autopilot", () => {
  it("passes the Autopilot settings on to the Forge", async () => {
    const started: unknown[] = [];
    const address = await serve({ startRun: async (input) => (started.push(input), { id: 1 } as never) });
    const autopilot = { enabled: true, directives: "Keep it small.", keepHuman: ["spec"], maxRejections: 2 };

    const res = await post(address, { projectId: 1, task: "A bug.", workflow: "bugfix", autopilot });

    expect(res.status).toBe(201);
    expect(started).toMatchObject([{ autopilot }]);
  });

  it("answers 400 with the Forge's message when the settings are refused", async () => {
    const address = await serve({
      startRun: async () => {
        throw new InvalidAutopilotError('"party" is not a Gate kind; the Gate kinds are final, spec.');
      },
    });

    const res = await post(address, { projectId: 1, task: "A bug.", autopilot: { enabled: true, keepHuman: ["party"] } });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: '"party" is not a Gate kind; the Gate kinds are final, spec.' });
  });
});

describe("GET /api/team", () => {
  it("lists the Orchestrator seat", async () => {
    const seat = { seat: "orchestrator", runner: { value: "claude", source: "default" }, model: { value: "opus", source: "default" }, effort: { value: "high", source: "default" } };
    const address = await serve({ team: async () => ({ seats: [seat], catalog: {} }) as never });

    const res = await fetch(`${address}/api/team`);

    expect((await res.json()).seats).toEqual([seat]);
  });
});

describe("POST /api/runs/:id/take-over", () => {
  const take = (address: string, id: number) => fetch(`${address}/api/runs/${id}/take-over`, { method: "POST" });

  it("takes the Run over and answers with its detail", async () => {
    const taken: number[] = [];
    const address = await serve({ takeOverRun: async (id) => (taken.push(id), { id, autopilot: null } as never) });

    const res = await take(address, 7);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 7, autopilot: null });
    expect(taken).toEqual([7]);
  });

  it("answers 404 for an unknown Run", async () => {
    const address = await serve({ takeOverRun: async () => { throw new RunNotFoundError("No Run 9."); } });
    const res = await take(address, 9);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "No Run 9." });
  });

  it("answers 409 for a Run not on Autopilot or already over", async () => {
    const address = await serve({ takeOverRun: async () => { throw new RunStateError("Run 3 is not on Autopilot."); } });
    const res = await take(address, 3);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Run 3 is not on Autopilot." });
  });
});
