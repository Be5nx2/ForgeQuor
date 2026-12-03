import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { createTestDatabase } from "../harness/database.js";

/** osg-01: a Run no longer keeps an Orchestrator session, so a Run on Autopilot at upgrade time asks fresh at its next Gate. */
describe("the Run's Orchestrator session", () => {
  let pool: pg.Pool;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    ({ pool, drop } = await createTestDatabase());
  });
  afterAll(async () => {
    await drop();
  });

  it("is no longer stored once the migrations ran", async () => {
    const { rows } = await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'runs' AND column_name = 'orchestrator_session'");
    expect(rows).toEqual([]);
  });
});
