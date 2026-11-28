import { afterEach, describe, expect, it } from "vitest";
import { InvalidBaseBranchError } from "../../src/forge/errors.js";
import type { Forge } from "../../src/forge/forge.js";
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

const post = (address: string, body: unknown) =>
  fetch(`${address}/api/runs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("POST /api/runs with a baseBranch", () => {
  it("hands the Base branch to the Forge and answers 201", async () => {
    const seen: unknown[] = [];
    const address = await serve({ startRun: async (input) => (seen.push(input), { id: 1 } as any) });

    const res = await post(address, { projectId: 1, task: "Do it.", baseBranch: "integration" });

    expect(res.status).toBe(201);
    expect(seen).toMatchObject([{ projectId: 1, baseBranch: "integration" }]);
  });

  it("answers 400 with the message when the remote does not have the branch", async () => {
    const message = 'Base branch "nope" does not exist on the remote: pick one of its branches.';
    const address = await serve({
      startRun: async () => {
        throw new InvalidBaseBranchError(message);
      },
    });

    const res = await post(address, { projectId: 1, task: "Do it.", baseBranch: "nope" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: message });
  });

  it("answers 400 to a Base branch that is not a name", async () => {
    const address = await serve({ startRun: async () => ({ id: 1 }) as any });

    expect((await post(address, { projectId: 1, task: "Do it.", baseBranch: 7 })).status).toBe(400);
  });
});

describe("GET /api/projects/:id/branches", () => {
  it("answers the remote's branches, the default one first", async () => {
    const address = await serve({ listBranches: async () => ({ default: "main", branches: ["main", "integration"] }) });

    const res = await fetch(`${address}/api/projects/3/branches`);

    expect(await res.json()).toEqual({ default: "main", branches: ["main", "integration"] });
  });

  it("answers 404 for an unknown Project", async () => {
    const address = await serve({
      listBranches: async () => {
        throw new Error("No Project 9.");
      },
    });

    expect((await fetch(`${address}/api/projects/9/branches`)).status).toBe(404);
  });
});

describe("the Run form's reads with a baseBranch", () => {
  it("pass it on and answer 400 when it is refused", async () => {
    const seen: unknown[] = [];
    const address = await serve({
      listWorkflows: async (id, base) => {
        seen.push([id, base]);
        if (base === "nope") throw new InvalidBaseBranchError("no such branch");
        return { workflows: [], problem: null };
      },
    });

    expect((await fetch(`${address}/api/projects/3/workflows?baseBranch=integration`)).status).toBe(200);
    expect((await fetch(`${address}/api/projects/3/workflows?baseBranch=nope`)).status).toBe(400);
    expect(seen).toEqual([[3, "integration"], [3, "nope"]]);
  });
});
