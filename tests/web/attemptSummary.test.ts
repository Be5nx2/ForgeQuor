import { describe, expect, it } from "vitest";
import { classifySummary } from "../../web/src/attemptSummary.js";

describe("classifySummary", () => {
  it("classifies a bare JSON object as json", () => {
    const r = classifySummary('{"action":"approve","reasoning":"Looks good"}');
    expect(r.kind).toBe("json");
    if (r.kind === "json") expect(r.indented).toBe(JSON.stringify({ action: "approve", reasoning: "Looks good" }, null, 2));
  });

  it("classifies JSON with surrounding whitespace as json", () => {
    const r = classifySummary('  {"action":"approve"}  ');
    expect(r.kind).toBe("json");
    if (r.kind === "json") expect(r.indented).toBe(JSON.stringify({ action: "approve" }, null, 2));
  });

  it("classifies markdown with a fenced json block as markdown", () => {
    const md = '## Summary\n\n```json\n{"key":"value"}\n```\n\nDone.';
    expect(classifySummary(md).kind).toBe("markdown");
  });

  it("classifies plain text as markdown", () => {
    expect(classifySummary("The fix is complete.").kind).toBe("markdown");
  });

  it("classifies invalid JSON that looks like JSON as markdown", () => {
    expect(classifySummary('{"action":"approve"').kind).toBe("markdown");
  });
});
