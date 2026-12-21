import type { Review } from "./types.js";
import type { WorkflowContext } from "./workflow.js";

/**
 * What a Review left for later (cr-03): the remarks its follow-up rounds listed as Non-blocking, which did not send the
 * Developer back. The Review Brief gathers them in a section of its own, and the final Gate's evidence links to it.
 */

/** The sections of a Review, as its format names them: one of them on a line of its own ends the section before it. */
const SECTION = /^[ \t*_#>]*(summary|earlier findings|findings|non-blocking|dropped|doubts|recommendation)[ \t*_]*:[ \t*_]*(.*)$/i;
const isNone = (text: string) => /^[*_`\s]*none\.?[*_`\s]*$/i.test(text);

/**
 * The remarks a Review lists under "Non-blocking:", one per item (a bullet and the lines that continue it), in order; none
 * when it has no such section or says "None.".
 */
export function nonBlockingOf(body: string): string[] {
  const remarks: string[] = [];
  let inside = false;
  for (const line of body.split("\n")) {
    const section = SECTION.exec(line);
    if (section) {
      inside = section[1]!.toLowerCase() === "non-blocking";
      const rest = section[2]!.trim();
      if (inside && rest && !isNone(rest)) remarks.push(rest);
      continue;
    }
    if (!inside || !line.trim()) continue;
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      if (!isNone(item[1]!)) remarks.push(item[1]!.trim());
    } else if (remarks.length) {
      remarks[remarks.length - 1] += ` ${line.trim()}`;
    } else if (!isNone(line)) {
      remarks.push(line.trim());
    }
  }
  return remarks;
}

/** Two remarks are the same when they differ only in case, spacing or a closing full stop. */
const sameRemark = (remark: string) => remark.toLowerCase().replace(/\s+/g, " ").replace(/[.\s]+$/, "");

/**
 * What the Review left for later in an Iteration: the Non-blocking remarks of the final Review of each round (the
 * Consolidator's in duo, so a remark it dropped is not kept), each once. The latest round comes first and its wording wins.
 */
export function leftForLaterOf(rounds: Review[]): string[] {
  const seen = new Set<string>();
  const remarks: string[] = [];
  for (const round of [...rounds].reverse()) {
    for (const remark of nonBlockingOf(round.body)) {
      const key = sameRemark(remark);
      if (seen.has(key)) continue;
      seen.add(key);
      remarks.push(remark);
    }
  }
  return remarks;
}

/** The heading of the Review Brief's section that gathers what the Review left for later. */
export const LEFT_FOR_LATER_HEADING = "## Left for later";

/** The Review Brief's "Left for later" section, from the final Reviews of the Iteration's rounds; empty when there is nothing. */
export function leftForLaterSection(rounds: Review[]): string {
  const remarks = leftForLaterOf(rounds);
  if (!remarks.length) return "";
  return `${LEFT_FOR_LATER_HEADING}\n\nThe Review did not ask for these, so they did not send the Developer back:\n\n${remarks.map((r) => `- ${r}`).join("\n")}`;
}

/** What the final Gate shows beside its reason: the remarks left for later and the link to the Review Brief that holds them; nothing when there are none. */
export async function leftForLaterEvidence(ctx: Pick<WorkflowContext, "records">): Promise<string | undefined> {
  const remarks = leftForLaterOf(await ctx.records.iterationFinalReviews());
  if (!remarks.length) return undefined;
  const link = await ctx.records.briefLink();
  const where = link ? `in the Review Brief comment on the pull request, under [Left for later](${link})` : "in the Review Brief";
  const count = remarks.length === 1 ? "1 remark" : `${remarks.length} remarks`;
  return `The Review left ${count} for later, ${where}:\n\n${remarks.map((r) => `- ${r}`).join("\n")}`;
}
