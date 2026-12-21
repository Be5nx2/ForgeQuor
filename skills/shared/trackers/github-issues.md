# Issue tracker: GitHub Issues

Tickets, their blocking and triage live in **GitHub Issues** of this repository; specs live in `docs/specs/` and each has a spec issue that points at it. Every operation goes through the `gh` CLI.

> TODO(user): fill in the repository once, then every skill can rely on it.

- **Repository:** `<owner>/<name>`

## Before any operation

- `gh auth status` must pass. If it does not, stop and ask the human to run `gh auth login`; do not fall back to local files (a second tracker splits the work).
- The repository is the GitHub remote of this checkout (`origin`): `gh repo view --json nameWithOwner -q .nameWithOwner` prints it, and is what fills in the line above. `gh` picks it up by itself inside the checkout, `{owner}` and `{repo}` included in `gh api` paths; outside it, add `-R <owner>/<name>`. With several GitHub remotes, `gh repo set-default` once.
- Sub-issues and blocking need a recent `gh` (2.106 has them): if `gh issue create --help` lists no `--parent` or `--blocked-by`, ask the human to upgrade it.
- The labels below must exist. Create the missing ones once (`--force` updates an existing one):

```bash
for l in spec needs-triage needs-info ready-for-agent ready-for-human wontfix bug enhancement \
         wayfinder:map wayfinder:research wayfinder:prototype wayfinder:grilling wayfinder:task; do
  gh label create "$l" --force
done
```

## Where the spec lives

A spec is a **file**, `docs/specs/<slug>.md`, committed like code, plus a **spec issue** labelled `spec` whose body links to the file. Why this option rather than the spec in an issue body:

- the spec is reviewed in a pull request, with a diff, and later changes to it are too; an issue body has no review and no history worth reading;
- Forgequor's Spec Writer already writes `docs/specs/<slug>.md` and its spec Gate shows that file, so Runs on the Project work unchanged;
- `code-review` finds the spec through `#n` in the commits (the ticket, then its parent spec issue, then the file) and falls back to `docs/specs/` by itself;
- the spec issue still gives `/to-tickets` a native parent: tickets are its sub-issues, so their progress and the frontier hang off one issue.

The spec issue holds no copy of the spec, only a one-line problem statement and the link, so the spec lives in one place.

## Mapping from skill vocabulary

| Skill says | `gh` operation |
|---|---|
| "publish a spec" (`/to-spec`) | write `docs/specs/<slug>.md` and open its pull request (`docs/<slug>` branch); then `gh issue create --label spec --title "Spec: <title>" --body "<one-line problem>. Spec: [docs/specs/<slug>.md](https://github.com/<owner>/<name>/blob/<default branch>/docs/specs/<slug>.md) (pull request #<pr> until merged)"` |
| "publish tickets" (`/to-tickets`) | blockers first, one `gh issue create --parent <spec#> --blocked-by <n>,<m> --label ready-for-agent --title "<title>" --body-file <file>` per ticket, body in the format below |
| "sub-issue of the parent" | `--parent <spec#>` at creation, or `gh issue edit <n> --parent <spec#>` |
| "blocked by" | native relation: `--blocked-by` at creation, or `gh issue edit <n> --add-blocked-by <m>` (`--remove-blocked-by` to undo); keep the body's `Blocked by:` line the same |
| "triage label" | `gh issue edit <n> --add-label <role> --remove-label <old role>`, see "Triage labels" below |
| "fetch the ticket" | `gh issue view <n> --comments`; its spec: `gh issue view <n> --json parent`, then the spec issue and the file it links |
| "comment" | `gh issue comment <n> --body-file <file>` |
| "claim / start" | `gh issue edit <n> --add-assignee @me` |
| "close / resolve" | the pull request body says `Closes #<n>` (one line per ticket); the merge closes it. An integration branch's pull request (`implement-spec`) lists every ticket and the spec issue. Check the boxes of the acceptance criteria met before. A pull request into another branch than the default one closes nothing: close by hand after the merge, `gh issue close <n> --comment "Done in #<pr>"` |
| "wontfix" | `gh issue edit <n> --add-label wontfix`, then `gh issue close <n> --reason "not planned" --comment "<why>"` |
| "frontier" | open, unassigned issues whose blockers are all closed, query below |

Refer to issues as `#<n>` in commits and pull requests; GitHub links them.

## Ticket format

Title: what the ticket makes work, as a short sentence. Body:

```markdown
## What to build

The end-to-end behaviour this makes work, from the user's perspective.

## Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2

Spec: #<spec issue> (`docs/specs/<slug>.md`)
Blocked by: #<n>, #<m> | none
```

The native blocked-by relation is the truth: the frontier query and GitHub's own view read it. The `Blocked by:` line repeats it for whoever reads the body alone; write it in the second pass, once the blockers have real numbers (a placeholder `#<n>` links to an unrelated issue).

## Frontier

Open, unassigned issues whose blockers are all closed. Under one spec (`parent` is the spec issue's number):

```bash
gh api graphql -F owner='{owner}' -F name='{repo}' -F parent=<spec#> -f query='
query($owner:String!,$name:String!,$parent:Int!){
  repository(owner:$owner,name:$name){ issue(number:$parent){
    subIssues(first:100){ nodes{ number title state
      assignees(first:1){ totalCount }
      blockedBy(first:50){ nodes{ number state } } } } } } }' \
  --jq '.data.repository.issue.subIssues.nodes[]
    | select(.state=="OPEN" and .assignees.totalCount==0)
    | select(all(.blockedBy.nodes[]; .state=="CLOSED"))
    | "#\(.number) \(.title)"'
```

For the whole repository, query `issues(states:OPEN, first:100)` instead of the spec's `subIssues` (drop the `state` test), and filter on the `ready-for-agent` label when only agent work is wanted.

## Wayfinding operations

| Wayfinder says | `gh` operation |
|---|---|
| create the map | `gh issue create --label wayfinder:map --title "<destination>" --body-file <map body>` |
| create a ticket | `gh issue create --parent <map#> --label wayfinder:<type> --title "<question>" --body-file <file>` |
| wire blocking (second pass) | `gh issue edit <n> --add-blocked-by <m>` |
| frontier | the frontier query above with the map's number as `parent` |
| claim | `gh issue edit <n> --add-assignee @me` |
| resolve | `gh issue comment <n> --body-file <answer>`, then `gh issue close <n>`, then edit the map's Decisions so far (`gh issue edit <map#> --body-file <map body>`) |
| rule out of scope | `gh issue close <n> --reason "not planned" --comment "<why>"`, one line in the map's Out of scope |

## Triage

- A bare `#42` may be an issue or a pull request: `gh api repos/{owner}/{repo}/issues/42 --jq 'has("pull_request")'` tells which (`gh issue view` or `gh pr view` then).
- External pull requests are a request surface. External means an author who is not `OWNER`, `MEMBER` or `COLLABORATOR`: `gh api repos/{owner}/{repo}/pulls --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | "#\(.number) \(.title)"'`.
- Unlabelled issues: `gh issue list --search "no:label"`; one role: `gh issue list --label needs-triage`.

### Triage labels

Canonical role → GitHub label, created by the setup above.

| Role | Label | Meaning |
|---|---|---|
| `needs-triage` | `needs-triage` | Maintainer needs to evaluate |
| `needs-info` | `needs-info` | Waiting on reporter for more information |
| `ready-for-agent` | `ready-for-agent` | Fully specified, ready for an AFK agent |
| `ready-for-human` | `ready-for-human` | Requires human implementation |
| `wontfix` | `wontfix` | Will not be actioned |

Category roles: `bug`, `enhancement`. A spec issue carries `spec` and no triage label; a wayfinder map and its tickets carry only `wayfinder:` labels.
