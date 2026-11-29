export type SummaryDisplay = { kind: "json"; indented: string } | { kind: "markdown" };

/** Classifies an attempt's final text: valid JSON (whole text) → indented block; anything else → Markdown. */
export function classifySummary(text: string): SummaryDisplay {
  const trimmed = text.trim();
  try {
    const parsed = JSON.parse(trimmed);
    return { kind: "json", indented: JSON.stringify(parsed, null, 2) };
  } catch {
    return { kind: "markdown" };
  }
}

/** Returns the indented JSON for a text that classifies as json, or the original text otherwise. */
export function indentedIfJson(text: string): string {
  const r = classifySummary(text);
  return r.kind === "json" ? r.indented : text;
}
