import { describe, expect, it } from "vitest";
import { createChecksTurns } from "../../src/forge/checks-turns.js";

const never = () => new AbortController().signal;

describe("Checks turns", () => {
  it("gives the turn at once when no Run holds it", async () => {
    const turns = createChecksTurns();

    const release = await turns.take(1, never());

    expect(release).toBeTypeOf("function");
    expect(turns.waitingBehind(1)).toBeNull();
  });

  it("makes a second Run wait behind the first, and gives it the turn when the first releases", async () => {
    const turns = createChecksTurns();
    const first = (await turns.take(1, never()))!;
    let second: (() => void) | null = null;
    void turns.take(2, never()).then((r) => (second = r));
    await Promise.resolve();

    expect(second).toBeNull();
    expect(turns.waitingBehind(2)).toBe(1);

    first();
    await Promise.resolve();

    expect(second).toBeTypeOf("function");
    expect(turns.waitingBehind(2)).toBeNull();
  });

  it("serves the waiting Runs in the order they asked", async () => {
    const turns = createChecksTurns();
    const served: number[] = [];
    const first = (await turns.take(1, never()))!;
    const asks = [2, 3, 4].map((id) => turns.take(id, never()).then((release) => (served.push(id), release!())));

    expect(turns.waitingBehind(4)).toBe(1);
    first();
    await Promise.all(asks);

    expect(served).toEqual([2, 3, 4]);
  });

  it("drops a Run stopped while it waits, without giving it the turn, and keeps the order for the others", async () => {
    const turns = createChecksTurns();
    const first = (await turns.take(1, never()))!;
    const stop = new AbortController();
    const stopped = turns.take(2, stop.signal);
    const third = turns.take(3, never());

    stop.abort();
    expect(await stopped).toBeNull();
    expect(turns.waitingBehind(2)).toBeNull();

    first();
    expect(await third).toBeTypeOf("function");
  });

  it("answers null at once to a Run already stopped", async () => {
    const turns = createChecksTurns();
    const stop = new AbortController();
    stop.abort();

    expect(await turns.take(1, stop.signal)).toBeNull();
    expect(await turns.take(2, never())).toBeTypeOf("function");
  });

  it("frees the turn only once, however many times it is released", async () => {
    const turns = createChecksTurns();
    const first = (await turns.take(1, never()))!;
    const second = turns.take(2, never());
    let thirdServed = false;
    void turns.take(3, never()).then(() => (thirdServed = true));

    first();
    first();
    await second;
    await Promise.resolve();

    expect(thirdServed).toBe(false);
    expect(turns.waitingBehind(3)).toBe(2);
  });

  it("tells whoever listens each time a Run's standing changes (turn taken, waiting, turn released)", async () => {
    const changes: number[] = [];
    const turns = createChecksTurns((runId) => changes.push(runId));
    const first = (await turns.take(1, never()))!;
    const second = turns.take(2, never());

    first();
    (await second)!();

    expect(changes).toEqual([1, 2, 1, 2, 2]);
  });
});
