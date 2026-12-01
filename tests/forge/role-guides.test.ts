import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { architectAgent } from "../../src/forge/architect.js";
import { bugfixAgent, developerAgent } from "../../src/forge/developer.js";
import { grillerAgent } from "../../src/forge/feature.js";
import { GUIDED_AGENTS, roleGuidesFor, ROLE_GUIDES_FILE } from "../../src/forge/role-guides.js";
import { specWriterAgent } from "../../src/forge/spec.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A worktree holding these files (path → content). */
function worktree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "role-guides-"));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

describe("Role Guides", () => {
  it("can be given to every Agent a Step runs", () => {
    const named = [grillerAgent, specWriterAgent, architectAgent, developerAgent, bugfixAgent].map((a) => a.name);
    // The Artist, the Reviewers, the Consolidator and the Combiner are named where their Steps run them.
    for (const name of [...named, "artist", "reviewer-a", "reviewer-b", "consolidator", "combiner"]) expect(GUIDED_AGENTS).toContain(name);
  });

  it("are none when the Project has no roles file", () => {
    expect(roleGuidesFor(worktree({}), "developer")).toEqual({ ok: true, text: "" });
  });

  it("are none for an Agent the roles file does not name", () => {
    const dir = worktree({ [ROLE_GUIDES_FILE]: "architect: agents/architect.md\n", "agents/architect.md": "Design." });
    expect(roleGuidesFor(dir, "developer")).toEqual({ ok: true, text: "" });
  });

  it("give the named file's content, under its path, below the rule that Forgequor's instructions win", () => {
    const dir = worktree({ [ROLE_GUIDES_FILE]: "developer: agents/builder.md\n", "agents/builder.md": "Scene first.\n" });
    const guides = roleGuidesFor(dir, "developer");
    expect(guides.ok).toBe(true);
    const text = (guides as { text: string }).text;
    expect(text).toContain(ROLE_GUIDES_FILE);
    expect(text).toMatch(/where they disagree, the instructions above win/);
    expect(text).toContain("--- agents/builder.md ---\nScene first.");
  });

  it("give several files in the order the roles file lists them", () => {
    const dir = worktree({
      [ROLE_GUIDES_FILE]: "reviewer-a: [agents/reviewer.md, docs/method.md]\n",
      "agents/reviewer.md": "Review.",
      "docs/method.md": "Passes.",
    });
    const text = (roleGuidesFor(dir, "reviewer-a") as { text: string }).text;
    expect(text.indexOf("--- agents/reviewer.md ---")).toBeGreaterThan(-1);
    expect(text.indexOf("--- docs/method.md ---")).toBeGreaterThan(text.indexOf("Review."));
  });

  it("refuse a file that is not a mapping of Agents", () => {
    const guides = roleGuidesFor(worktree({ [ROLE_GUIDES_FILE]: "- developer\n" }), "developer");
    expect(guides).toEqual({ ok: false, error: `${ROLE_GUIDES_FILE} must map Agent names to guide files.` });
  });

  it("refuse YAML that does not parse", () => {
    const guides = roleGuidesFor(worktree({ [ROLE_GUIDES_FILE]: "developer: [a\n" }), "developer");
    expect(guides.ok).toBe(false);
    expect((guides as { error: string }).error).toMatch(new RegExp(`^${ROLE_GUIDES_FILE} is not valid YAML`));
  });

  it("refuse an Agent name Forgequor does not have, naming the ones it has", () => {
    const guides = roleGuidesFor(worktree({ [ROLE_GUIDES_FILE]: "reviewer: agents/reviewer.md\n" }), "developer");
    expect(guides.ok).toBe(false);
    expect((guides as { error: string }).error).toMatch(/"reviewer" is not an Agent.*reviewer-a, reviewer-b/);
  });

  it("refuse a guide that is not a path, or an empty list", () => {
    for (const value of ["42", "[]", "[agents/a.md, 3]", "''"]) {
      const guides = roleGuidesFor(worktree({ [ROLE_GUIDES_FILE]: `developer: ${value}\n` }), "architect");
      expect(guides, value).toEqual({ ok: false, error: `${ROLE_GUIDES_FILE}: developer must name a guide file, or a list of them.` });
    }
  });

  it("refuse a path outside the repository", () => {
    for (const path of ["/etc/passwd", "../secret.md", "agents/../../secret.md"]) {
      const guides = roleGuidesFor(worktree({ [ROLE_GUIDES_FILE]: `developer: ${path}\n` }), "architect");
      expect(guides, path).toEqual({ ok: false, error: `${ROLE_GUIDES_FILE}: ${path} is outside the repository.` });
    }
  });

  it("refuse a guide that links out of the repository", () => {
    const secret = worktree({ "secret.md": "do not read" });
    const dir = worktree({ [ROLE_GUIDES_FILE]: "developer: agents/builder.md\n" });
    mkdirSync(join(dir, "agents"), { recursive: true });
    symlinkSync(join(secret, "secret.md"), join(dir, "agents/builder.md"));
    expect(roleGuidesFor(dir, "developer")).toEqual({ ok: false, error: `${ROLE_GUIDES_FILE}: agents/builder.md is outside the repository.` });
  });

  it("refuse a guide missing on the Run's branch, for the Agent that needs it", () => {
    const dir = worktree({ [ROLE_GUIDES_FILE]: "developer: agents/builder.md\narchitect: agents/missing.md\n", "agents/builder.md": "ok" });
    expect(roleGuidesFor(dir, "developer").ok).toBe(true);
    expect(roleGuidesFor(dir, "architect")).toEqual({ ok: false, error: `${ROLE_GUIDES_FILE} names agents/missing.md for the architect, but it is not a file on this branch.` });
  });
});
