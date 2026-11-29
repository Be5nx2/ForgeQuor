export interface InboxFilter {
  status: string;
  nature: string;
  target: string;
}

export interface InboxEmptyState {
  title: string;
  text: string;
}

export function initialInboxFilter(): InboxFilter {
  return { status: "new", nature: "", target: "" };
}

/** The empty-state copy when the inbox returns no notes for the current filter. */
export function inboxEmptyState(filter: InboxFilter): InboxEmptyState {
  const hasFilter = filter.status || filter.nature || filter.target;
  if (filter.status === "new" && !filter.nature && !filter.target) {
    return { title: "Nothing left to triage", text: "All new notes have been triaged or dismissed." };
  }
  if (hasFilter) {
    return { title: "No note matches these filters", text: "Change the filters to see more notes." };
  }
  return { title: "No note yet", text: "Use + Note in the sidebar to jot down what you notice while using Forgequor." };
}
