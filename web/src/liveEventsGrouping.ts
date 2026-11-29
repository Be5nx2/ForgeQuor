export type LiveKind = "text" | "tool" | "other" | "thinking";

export interface LiveLine {
  kind: LiveKind;
  summary: string;
  at: string;
}

export interface DisplayLine extends LiveLine {
  /** Number of thinking events collapsed into this line; only present on thinking lines. */
  count?: number;
}

/**
 * Adds `incoming` to `lines`, keeping at most `cap` non-thinking lines.
 * Thinking lines are uncapped and never displace real events.
 */
export function accumulate<T extends LiveLine>(lines: readonly T[], incoming: T, cap: number): T[] {
  const next = [...lines, incoming];
  if (incoming.kind === "thinking") return next;
  const excess = next.filter((l) => l.kind !== "thinking").length - cap;
  if (excess <= 0) return next;
  let dropped = 0;
  return next.filter((l) => {
    if (l.kind !== "thinking" && dropped < excess) {
      dropped++;
      return false;
    }
    return true;
  });
}

/** Collapses consecutive thinking lines into a single "thinking…" line (latest time, total count). */
export function groupThinking(lines: readonly LiveLine[]): DisplayLine[] {
  const out: DisplayLine[] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (line.kind === "thinking" && last?.kind === "thinking") {
      out[out.length - 1] = { kind: "thinking", summary: "thinking…", at: line.at, count: (last.count ?? 1) + 1 };
    } else if (line.kind === "thinking") {
      out.push({ kind: "thinking", summary: "thinking…", at: line.at, count: 1 });
    } else {
      out.push(line);
    }
  }
  return out;
}
