import type { StepAttempt } from "./api.js";

type Consumption = NonNullable<StepAttempt["consumption"]>;

/** A Runner's share of a Run's Consumption: its attempts' sums, the cost over those that state one, and whether one is partial. */
export interface RunnerTotal extends Consumption {
  runner: string;
}

/** A token count shortened for reading: 1228 → "1.2k", 153959 → "154k", 12_400_000 → "12M". */
function short(n: number): string {
  const unit = (value: number, suffix: string) => `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10}${suffix}`;
  if (n < 1000) return String(n);
  if (Math.round(n / 1000) < 1000) return unit(n / 1000, "k");
  return unit(n / 1_000_000, "M");
}

const counts = (c: Consumption) => `in ${short(c.inputTokens)} · out ${short(c.outputTokens)} · cache write ${short(c.cacheWriteTokens)} · cache read ${short(c.cacheReadTokens)}`;
const dollars = (n: number) => `$${n.toFixed(2)}`;

/** One attempt's Consumption on one line; null when it has none. */
export function consumptionLine(c: Consumption | null): string | null {
  if (!c) return null;
  if (c.partial) return `${counts(c)} · partial, no cost`;
  return c.costUsd === null ? counts(c) : `${counts(c)} · ${dollars(c.costUsd)}`;
}

/** The Run's Consumption per Runner, in the order the Runners first appear; each Runner draws on its own Quota. */
export function runConsumption(attempts: readonly Pick<StepAttempt, "runner" | "consumption">[]): RunnerTotal[] {
  const totals = new Map<string, RunnerTotal>();
  for (const { runner, consumption: c } of attempts) {
    if (!c) continue;
    const t = totals.get(runner) ?? { runner, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, costUsd: null, partial: false };
    t.inputTokens += c.inputTokens;
    t.outputTokens += c.outputTokens;
    t.cacheWriteTokens += c.cacheWriteTokens;
    t.cacheReadTokens += c.cacheReadTokens;
    if (c.costUsd !== null) t.costUsd = (t.costUsd ?? 0) + c.costUsd;
    t.partial ||= c.partial;
    totals.set(runner, t);
  }
  return [...totals.values()];
}

/** A Runner's total on one line; a cost that leaves out partial attempts says it is a lower bound. */
export function totalLine(t: RunnerTotal): string {
  const cost =
    t.costUsd === null ? (t.partial ? " · partial, no cost" : "") : ` · ${dollars(t.costUsd)}${t.partial ? ", at least (partial attempts)" : ""}`;
  return `${t.runner}: ${counts(t)}${cost}`;
}
