import { claudeConsumption } from "./claude.js";
import { codexConsumption } from "./codex.js";
import type { Consumption } from "./runner.js";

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
