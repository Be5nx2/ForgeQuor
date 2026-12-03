import type pg from "pg";
import { readConsumption } from "../runner/consumption.js";
import type { Consumption } from "../runner/runner.js";

/** The SQL assignments that store a Consumption from parameters `$n` to `$n+5`, and mark the attempt counted. */
export function consumptionAssignments(n: number): string {
  return `input_tokens = $${n}, output_tokens = $${n + 1}, cache_write_tokens = $${n + 2}, cache_read_tokens = $${n + 3}, cost_usd = $${n + 4}, consumption_partial = $${n + 5}, consumption_counted = true`;
}

/** The parameters for `consumptionAssignments`: all null when there is nothing to count. */
export function consumptionValues(c: Consumption | undefined): unknown[] {
  return c ? [c.inputTokens, c.outputTokens, c.cacheWriteTokens, c.cacheReadTokens, c.costUsd, c.partial] : [null, null, null, null, null, null];
}

/** An attempt row's Consumption, null when it has none. */
export function toConsumption(r: Record<string, any>): Consumption | null {
  if (r.input_tokens === null || r.input_tokens === undefined) return null;
  return {
    inputTokens: Number(r.input_tokens),
    outputTokens: Number(r.output_tokens),
    cacheWriteTokens: Number(r.cache_write_tokens),
    cacheReadTokens: Number(r.cache_read_tokens),
    costUsd: r.cost_usd === null ? null : Number(r.cost_usd),
    partial: Boolean(r.consumption_partial),
  };
}

const BATCH = 20;

/**
 * Counts the Consumption of the finished attempts recorded before it was stored, from their logs, with the parser of the
 * Runner that wrote each one. Every attempt read is marked counted, even with nothing to count, so it is never read again.
 * Returns how many attempts it read.
 */
export async function backfillConsumption(pool: pg.Pool): Promise<number> {
  let read = 0;
  for (;;) {
    const { rows } = await pool.query(
      "SELECT id, runner, event_log FROM step_attempts WHERE NOT consumption_counted AND ended_at IS NOT NULL ORDER BY id LIMIT $1",
      [BATCH],
    );
    if (rows.length === 0) return read;
    for (const r of rows) {
      const consumption = readConsumption(r.runner, r.event_log ?? "");
      await pool.query(`UPDATE step_attempts SET ${consumptionAssignments(2)} WHERE id = $1`, [r.id, ...consumptionValues(consumption)]);
      read++;
    }
  }
}
