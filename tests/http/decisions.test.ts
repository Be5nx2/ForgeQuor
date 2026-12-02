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

const put = (address: string, id: number, body: unknown) =>
  fetch(`${address}/api/projects/${id}/decisions`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("the decisions folder route", () => {
  it("hands the folder to the Forge core", async () => {
    const set: unknown[] = [];
    const address = await serve({
      async setDecisionsFolder(id, folder) {
        set.push([id, folder]);
        return { id, decisionsFolder: folder } as any;
      },
    });

    const res = await put(address, 3, { decisionsFolder: "docs/decisions" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 3, decisionsFolder: "docs/decisions" });
    expect(set).toEqual([[3, "docs/decisions"]]);
  });

  it("refuses a path outside the repository with 400, a malformed body with 400, an unknown Project with 404", async () => {
    const address = await serve({
      async setDecisionsFolder(id) {
        if (id === 9) throw new Error("No Project 9.");
        throw new InvalidInputError('"/etc" is not a path inside the repository.');
      },
    });

    expect((await put(address, 1, { decisionsFolder: "/etc" })).status).toBe(400);
    expect((await put(address, 1, { decisionsFolder: 7 })).status).toBe(400);
    expect((await put(address, 9, { decisionsFolder: "docs/adr" })).status).toBe(404);
  });
});
