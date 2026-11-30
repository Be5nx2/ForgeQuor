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

const put = (url: string, body: unknown) => fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("the Quick Checks route", () => {
  it("passes a Project's Quick Checks and Wide Paths to the Forge core and answers the Project", async () => {
    let received: unknown;
    const address = await serve({
      async setQuickChecks(projectId, quick) {
        received = [projectId, quick];
        return { id: projectId, ...quick } as any;
      },
    });

    const res = await put(`${address}/api/projects/3/quick-checks`, { quickChecks: ["npm run quick"], widePaths: ["db"] });

    expect(res.status).toBe(200);
    expect(received).toEqual([3, { quickChecks: ["npm run quick"], widePaths: ["db"] }]);
  });

  it("answers 400 to lists that are not lists of strings", async () => {
    const address = await serve({});

    expect((await put(`${address}/api/projects/3/quick-checks`, { quickChecks: "npm run quick", widePaths: [] })).status).toBe(400);
    expect((await put(`${address}/api/projects/3/quick-checks`, { quickChecks: [], widePaths: [1] })).status).toBe(400);
  });

  it("answers 400 to a Wide Path outside the repository, 404 to an unknown Project", async () => {
    const address = await serve({
      async setQuickChecks(projectId) {
        if (projectId === 9) throw new Error("No Project 9.");
        throw new InvalidInputError('"../x" is not a path inside the repository.');
      },
    });

    expect((await put(`${address}/api/projects/3/quick-checks`, { quickChecks: [], widePaths: ["../x"] })).status).toBe(400);
    expect((await put(`${address}/api/projects/9/quick-checks`, { quickChecks: [], widePaths: [] })).status).toBe(404);
  });
});
