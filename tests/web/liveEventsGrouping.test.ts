import { describe, expect, it } from "vitest";
import { accumulate, groupThinking, type LiveLine } from "../../web/src/liveEventsGrouping.js";

const line = (kind: LiveLine["kind"], summary: string = kind, at = "10:00"): LiveLine => ({ kind, summary, at });
const thinking = (at = "10:00") => line("thinking", "system thinking_tokens", at);

describe("groupThinking", () => {
  it("passes non-thinking lines through unchanged", () => {
    const lines = [line("text", "hello"), line("tool", "Bash"), line("other", "result")];
    expect(groupThinking(lines)).toEqual(lines);
  });

  it("collapses a single thinking line to 'thinking…' keeping its time", () => {
    const result = groupThinking([thinking("10:05")]);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ kind: "thinking", summary: "thinking…", at: "10:05", count: 1 });
  });

  it("collapses consecutive thinking lines into one with the latest time and total count", () => {
    const result = groupThinking([thinking("10:00"), thinking("10:01"), thinking("10:02")]);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ kind: "thinking", summary: "thinking…", at: "10:02", count: 3 });
  });

  it("starts a new thinking line after a non-thinking event", () => {
    const lines = [thinking("10:00"), line("text", "hi", "10:01"), thinking("10:02")];
    const result = groupThinking(lines);
    expect(result).toHaveLength(3);
    expect(result[0]?.kind).toBe("thinking");
    expect(result[1]?.kind).toBe("text");
    expect(result[2]?.kind).toBe("thinking");
    expect(result[0]?.count).toBe(1);
    expect(result[2]?.count).toBe(1);
  });

  it("handles multiple thinking phases separated by real events", () => {
    const lines = [thinking("1"), thinking("2"), line("text", "x", "3"), thinking("4"), thinking("5"), thinking("6")];
    const result = groupThinking(lines);
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ kind: "thinking", summary: "thinking…", at: "2", count: 2 });
    expect(result[1]).toEqual({ kind: "text", summary: "x", at: "3" });
    expect(result[2]).toEqual({ kind: "thinking", summary: "thinking…", at: "6", count: 3 });
  });

  it("returns an empty array for empty input", () => {
    expect(groupThinking([])).toEqual([]);
  });
});

describe("accumulate", () => {
  it("adds a line and returns the new array", () => {
    const result = accumulate([], line("text"), 100);
    expect(result).toHaveLength(1);
  });

  it("caps non-thinking lines at the given limit, oldest dropped first", () => {
    let lines: LiveLine[] = [];
    for (let i = 0; i < 101; i++) lines = accumulate(lines, line("text", `t${i}`, `${i}`), 100);
    const non = lines.filter((l) => l.kind !== "thinking");
    expect(non).toHaveLength(100);
    expect(non[0]!.summary).toBe("t1");
  });

  it("does not count thinking lines against the cap", () => {
    let lines: LiveLine[] = [];
    for (let i = 0; i < 100; i++) lines = accumulate(lines, line("text", `t${i}`), 100);
    for (let i = 0; i < 50; i++) lines = accumulate(lines, thinking(), 100);
    const non = lines.filter((l) => l.kind !== "thinking");
    expect(non).toHaveLength(100);
    expect(non[0]!.summary).toBe("t0");
  });

  it("preserves thinking lines when trimming excess non-thinking lines", () => {
    // 2 real lines with a thinking line between them, then add one more with cap=2
    let lines: LiveLine[] = [line("text", "a"), thinking(), line("text", "b")];
    lines = accumulate(lines, line("text", "c"), 2);
    expect(lines.some((l) => l.kind === "thinking")).toBe(true);
    const non = lines.filter((l) => l.kind !== "thinking");
    expect(non.map((l) => l.summary)).toEqual(["b", "c"]);
  });
});
