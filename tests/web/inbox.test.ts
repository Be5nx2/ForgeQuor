import { describe, expect, it } from "vitest";
import { initialInboxFilter, inboxEmptyState } from "../../web/src/inbox.js";

describe("initialInboxFilter", () => {
  it("starts on new so the inbox opens on notes still to triage", () => {
    expect(initialInboxFilter()).toEqual({ status: "new", nature: "", target: "" });
  });
});

describe("inboxEmptyState", () => {
  it("says nothing left to triage when the only active filter is status=new", () => {
    const s = inboxEmptyState({ status: "new", nature: "", target: "" });
    expect(s.title).toBe("Nothing left to triage");
    expect(s.text).toMatch(/triaged or dismissed/);
  });

  it("says no match when status=new is combined with another filter", () => {
    const s = inboxEmptyState({ status: "new", nature: "feedback", target: "" });
    expect(s.title).toBe("No note matches these filters");
  });

  it("says no match for any other active filter combination", () => {
    expect(inboxEmptyState({ status: "triaged", nature: "", target: "" }).title).toBe("No note matches these filters");
    expect(inboxEmptyState({ status: "", nature: "idea", target: "" }).title).toBe("No note matches these filters");
    expect(inboxEmptyState({ status: "", nature: "", target: "workflow" }).title).toBe("No note matches these filters");
  });

  it("says no note yet when no filter is active", () => {
    const s = inboxEmptyState({ status: "", nature: "", target: "" });
    expect(s.title).toBe("No note yet");
  });
});
