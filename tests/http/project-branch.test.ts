import { afterEach, describe, expect, it } from "vitest";
import { InvalidInputError, type Forge } from "../../src/forge/forge.js";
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

const send = (method: string, url: string, body: unknown) => fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("the background refresh route", () => {
  it("refreshes the Project for its Base branch and answers what changed", async () => {
    let asked: unknown;
    const address = await serve({
      async refreshProject(projectId, baseBranch) {
        asked = [projectId, baseBranch];
        return { changed: true };
      },
    });

    const res = await send("POST", `${address}/api/projects/4/refresh`, { baseBranch: "integration" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ changed: true });
    expect(asked).toEqual([4, "integration"]);
  });

  it("answers 404 for an unknown Project", async () => {
    const address = await serve({
      async refreshProject() {
        throw new Error("No Project 9.");
      },
    });

    expect((await send("POST", `${address}/api/projects/9/refresh`, {})).status).toBe(404);
  });
});

describe("the main branch route", () => {
  it("sets the Project's main branch", async () => {
    let asked: unknown;
    const address = await serve({
      async setDefaultBranch(projectId, branch) {
        asked = [projectId, branch];
        return { id: projectId, defaultBranch: branch } as any;
      },
    });

    const res = await send("PUT", `${address}/api/projects/2/default-branch`, { branch: "develop" });

    expect(res.status).toBe(200);
    expect(asked).toEqual([2, "develop"]);
  });

  it("answers 400 to a missing name or a branch the remote does not have", async () => {
    const address = await serve({
      async setDefaultBranch() {
        throw new InvalidInputError('"nope" does not exist on the remote: pick one of its branches.');
      },
    });

    expect((await send("PUT", `${address}/api/projects/2/default-branch`, {})).status).toBe(400);
    expect((await send("PUT", `${address}/api/projects/2/default-branch`, { branch: "nope" })).status).toBe(400);
  });
});
