import { describe, expect, it } from "vitest";
import { checksToRun } from "../../src/forge/checks.js";

const project = { checks: ["npm run typecheck", "npm test"], quickChecks: ["npx vitest run --changed $FORGEQUOR_BASE_REF"], widePaths: ["src/store/migrations", "package.json"] };

describe("checksToRun", () => {
  it("runs the Checks when the Project has no Quick Checks", () => {
    expect(checksToRun({ ...project, quickChecks: [] }, ["src/web/a.ts"])).toEqual({ commands: project.checks, full: true });
  });

  it("runs only the Quick Checks when the change touches no Wide Path", () => {
    expect(checksToRun(project, ["src/web/a.ts", "README.md"])).toEqual({ commands: project.quickChecks, full: false });
  });

  it("runs the Checks when the change touches a Wide Path, a file or anything under a folder", () => {
    expect(checksToRun(project, ["src/store/migrations/035_x.sql", "src/a.ts"])).toEqual({ commands: project.checks, full: true });
    expect(checksToRun(project, ["package.json"]).full).toBe(true);
  });

  it("does not take a Wide Path for the prefix of a longer name", () => {
    expect(checksToRun(project, ["package.json.bak", "src/store/migrations-old/x.sql"]).full).toBe(false);
  });

  it("runs the Checks when the change could not be read", () => {
    expect(checksToRun(project, null)).toEqual({ commands: project.checks, full: true });
  });

  it("runs the Quick Checks for a change that touches nothing", () => {
    expect(checksToRun(project, []).commands).toEqual(project.quickChecks);
  });
});
