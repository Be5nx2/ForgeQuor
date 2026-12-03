import { describe, expect, it } from "vitest";
import type { StepAttempt } from "../../web/src/api.js";
import { consumptionLine, runConsumption, totalLine } from "../../web/src/consumption.js";

const full = { inputTokens: 2, outputTokens: 1228, cacheWriteTokens: 3561, cacheReadTokens: 153959, costUsd: 0.1433, partial: false };
const killed = { inputTokens: 40, outputTokens: 7, cacheWriteTokens: 1_250_000, cacheReadTokens: 12_400_000, costUsd: null, partial: true };
const codex = { inputTokens: 42021, outputTokens: 1002, cacheWriteTokens: 0, cacheReadTokens: 113536, costUsd: null, partial: false };

describe("consumptionLine", () => {
  it("shows the four counts shortened, then the cost", () => {
    expect(consumptionLine(full)).toBe("in 2 · out 1.2k · cache write 3.6k · cache read 154k · $0.14");
  });

  it("says partial, with no cost, for an attempt killed before its total", () => {
    expect(consumptionLine(killed)).toBe("in 40 · out 7 · cache write 1.3M · cache read 12M · partial, no cost");
  });

  it("shows no cost for a Runner that states none", () => {
    expect(consumptionLine(codex)).toBe("in 42k · out 1k · cache write 0 · cache read 114k");
  });

  it("goes to millions rather than show a thousand thousands", () => {
    expect(consumptionLine({ ...codex, cacheReadTokens: 999_999 })).toBe("in 42k · out 1k · cache write 0 · cache read 1M");
  });

  it("shows nothing for an attempt with nothing counted", () => {
    expect(consumptionLine(null)).toBeNull();
  });
});

describe("runConsumption", () => {
  const attempt = (runner: string, consumption: StepAttempt["consumption"]) => ({ runner, consumption });

  it("sums the Run's attempts per Runner, the cost over the attempts that state one, and says when one is partial", () => {
    const totals = runConsumption([attempt("claude", full), attempt("claude", killed), attempt("codex", codex), attempt("claude", null), attempt("codex", codex)]);

    expect(totals).toEqual([
      { runner: "claude", inputTokens: 42, outputTokens: 1235, cacheWriteTokens: 1_253_561, cacheReadTokens: 12_553_959, costUsd: 0.1433, partial: true },
      { runner: "codex", inputTokens: 84042, outputTokens: 2004, cacheWriteTokens: 0, cacheReadTokens: 227072, costUsd: null, partial: false },
    ]);
    expect(totals.map(totalLine)).toEqual([
      "claude: in 42 · out 1.2k · cache write 1.3M · cache read 13M · $0.14, at least (partial attempts)",
      "codex: in 84k · out 2k · cache write 0 · cache read 227k",
    ]);
  });

  it("is empty when no attempt was counted", () => {
    expect(runConsumption([attempt("claude", null)])).toEqual([]);
  });
});
