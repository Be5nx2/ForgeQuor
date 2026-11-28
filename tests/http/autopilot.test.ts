import { afterEach, describe, expect, it } from "vitest";
import { InvalidAutopilotError, type Forge } from "../../src/forge/forge.js";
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
