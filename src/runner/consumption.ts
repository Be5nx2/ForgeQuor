import type { Consumption } from "./runner.js";

/** The Consumption parsers of each Runner's output format: the Runners use them live, and the backfill on stored logs. */

const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : 0);

/**
 * The Consumption of a Claude Code Step from its parsed output lines: the `result` line's usage and cost, or, for a
 * Step killed before it, the usage of its `assistant` lines, the last one of each message (every content block
 * repeats its message's usage), partial and without a cost. Undefined when there is nothing to count.
 */
export function claudeConsumption(messages: readonly any[]): Consumption | undefined {
  const tokens = (u: any) => ({ inputTokens: count(u?.input_tokens), outputTokens: count(u?.output_tokens), cacheWriteTokens: count(u?.cache_creation_input_tokens), cacheReadTokens: count(u?.cache_read_input_tokens) });
  const final = messages.find((m) => m?.type === "result" && m.usage);
  if (final) return { ...tokens(final.usage), costUsd: typeof final.total_cost_usd === "number" ? final.total_cost_usd : null, partial: false };
  const perMessage = new Map<string, any>();
  for (const m of messages) if (m?.type === "assistant" && m.message?.usage) perMessage.set(typeof m.message.id === "string" ? m.message.id : `unnamed ${perMessage.size}`, m.message.usage);
  if (perMessage.size === 0) return undefined;
  const sum = { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0 };
  for (const u of perMessage.values()) for (const [k, v] of Object.entries(tokens(u))) sum[k as keyof typeof sum] += v;
  return { ...sum, costUsd: null, partial: true };
}

/**
 * The Consumption of a Codex Step from its parsed output lines: the sum of its `turn.completed` usages, with the cached
 * input (which Codex counts inside the input) as cache read. Codex states no cost. Undefined when no turn completed.
 */
export function codexConsumption(messages: readonly any[]): Consumption | undefined {
  const turns = messages.filter((m) => m?.type === "turn.completed" && m.usage);
  if (turns.length === 0) return undefined;
  const sum: Consumption = { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, costUsd: null, partial: false };
  for (const { usage: u } of turns) {
    const cached = count(u.cached_input_tokens);
    sum.inputTokens += Math.max(0, count(u.input_tokens) - cached);
    sum.cacheReadTokens += cached;
    sum.cacheWriteTokens += count(u.cache_write_input_tokens);
    sum.outputTokens += count(u.output_tokens);
  }
  return sum;
}


/**
 * Reads the Consumption of a Step attempt from its stored log, with the parser of the Runner that wrote it: the same one
 * the Runner uses live, so an attempt counted later reads as it would have then. Undefined when there is nothing to
 * count or the Runner is unknown.
 */
export function readConsumption(runner: string, eventLog: string): Consumption | undefined {
  const parse = runner === "claude" ? claudeConsumption : runner === "codex" ? codexConsumption : null;
  if (!parse) return undefined;
  const messages = eventLog.split("\n").flatMap((line) => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
  return parse(messages);
}
