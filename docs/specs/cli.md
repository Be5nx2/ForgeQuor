# The `forgequor` command

Source: the human's wish for a simple way to start and stop the app without thinking about it (grilled 2026-11-29). A first idea, the backend and the UI in their own Docker images, was dropped during the grilling; what was learned is in the Icebox. Vocabulary: `GLOSSARY.md`. Builds on the startup of `docs/specs/m1-walking-skeleton.md`.

## Problem Statement

Starting Forgequor today means opening a terminal in the checkout, running `npm start` and keeping that terminal open: closing it, or pressing Ctrl-C in the wrong tab, stops the app and every Agent with it. To know whether Forgequor is running, the human looks for the right terminal tab. To stop it, they find that tab again. There is no single place to read the logs once the terminal is gone, and the UI is reached by typing `127.0.0.1:4170` from memory.

## Solution

A `forgequor` command, available from any folder once installed with `npm link` in the checkout:

- `forgequor start` brings the app up in the background and returns, printing the link, the checkout's branch and the state of the tools. Running it again while Forgequor is up only prints the link.
- `forgequor stop` stops it, Agents included, without asking. Runs that were running restart their Step at the next start, as they already do after a restart.
- `forgequor restart`, `forgequor status`, `forgequor logs` and `forgequor open` cover the rest: restart, "is it running, and how", follow the log, open the UI.

The UI is also reached at `http://forgequor.localhost:4170`, which Chromium-based browsers (Brave, Chrome) send to the machine with no setup. The human bookmarks it once; a favicon drawn from the emblem makes the bookmark recognisable.

`npm start` stays as it is, for working on Forgequor in the foreground.

## User Stories

### Installing

1. As the human, I want to install the command once with `npm link` in my checkout, so that `forgequor` works from any folder afterwards.
2. As the human, I want the command to always run the checkout it was linked from, whatever my current folder, so that I never start the wrong copy by accident.
3. As the human, I want the README to explain the installation and every subcommand, so that I do not have to remember them.

### Starting

4. As the human, I want `forgequor start` to bring the whole app up and give me my terminal back, so that I can close it without stopping Forgequor.
5. As the human, I want `start` to start PostgreSQL itself when it is not running, so that I do not have to think about the database.
6. As the human, I want `start` to rebuild the UI, so that what I see always matches the checkout.
7. As the human, I want `start` to wait until Forgequor actually answers before saying it is up, so that the link it prints works right away.
8. As the human, I want `start` to print the link, so that I can open it in one click.
9. As the human, I want `start` to print the state of git, gh, claude and codex (✓ or ✗ with what to do), so that I see a missing sign-in before a Run fails on it.
10. As the human, I want `start` to print the checkout's branch and warn me when it is not `main`, so that I notice when I am running unfinished work.
11. As the human, I want `start` to say Forgequor is already running and print the link when it is, and succeed, so that I can run it without checking first.
12. As the human, I want `start` to refuse, with a clear message, when the port is taken by a Forgequor it did not start (an `npm start` in a terminal), so that two Forgequors never handle the same Runs and nothing of mine gets killed.
13. As the human, I want `start` to refuse, with a clear message, when the port is taken by something that is not Forgequor, so that I know what to free or which `FORGEQUOR_PORT` to set.
14. As the human, I want `start` to show the last lines of the log and fail when Forgequor does not come up, so that I see why without hunting for the log.
15. As the human, I want `start` to clean up quietly after a crash or a reboot left an outdated record of a running Forgequor, so that I never have to delete a file by hand.
16. As the human, I want the log archived by date at each start and every day while Forgequor runs, so that the current log stays short and earlier days are still there when something went wrong.
17. As the human, I want archived logs older than 14 days deleted automatically, and that number set with `FORGEQUOR_LOG_DAYS`, so that logs never fill my disk.
18. As the human, I want `start` to honour the port and settings of my `.env`, so that the command and `npm start` agree.

### Stopping

19. As the human, I want `forgequor stop` to stop Forgequor and every Agent and Check it started, without asking for confirmation, so that stopping is one command and leaves nothing running.
20. As the human, I want `stop` to remind me that running Runs restart their Step at the next start, so that I know nothing is lost.
21. As the human, I want `stop` to wait until Forgequor has really exited before returning, so that a `start` right after it works.
22. As the human, I want `stop` to say so and succeed when Forgequor is not running, so that I can run it without checking first.
23. As the human, I want `stop` to end Forgequor by force when it does not exit in time, and warn me that Agents may have survived, so that a stuck Forgequor never blocks me.
24. As the human, I want `stop` to refuse to stop a Forgequor it did not start (an `npm start` in a terminal), and tell me where it is, so that it never kills a process it does not own.

### Other subcommands

25. As the human, I want `forgequor restart` to stop then start, so that I can pick up a new version of the checkout in one command.
26. As the human, I want `forgequor status` to tell me whether Forgequor is running, so that I do not have to look for a terminal tab.
27. As the human, I want `status` to show the process, how long it has been up, the link, the branch and the state of the tools when it is running, so that I see everything in one place.
28. As the human, I want `status` to tell me when a Forgequor not started by the command answers on the port, so that I am not misled by "not running".
29. As the human, I want `status` to exit with success when running and failure when not, so that I can use it in a script.
30. As the human, I want `forgequor logs` to follow the log live, so that I can watch what Forgequor does.
31. As the human, I want `logs` to say when there is no log yet, so that an empty screen does not leave me guessing.
32. As the human, I want `forgequor open` to open Forgequor in my default browser, so that I never type the address.
33. As the human, I want `open` to warn me when Forgequor is not running, and still open the page, so that I understand an error page.
34. As the human, I want `forgequor` alone, `forgequor help` or an unknown subcommand to list the subcommands, so that I can find them.

### The link

35. As the human, I want the UI to answer on `http://forgequor.localhost:4170`, so that a bookmark named after the app works.
36. As the human, I want Forgequor to have a favicon drawn from the emblem, so that the bookmark and the tab are recognisable.
37. As the human, I want every link the command prints to use that address and the configured port, so that what I click and what I bookmark are the same.

## Implementation Decisions

- **A launcher module, the only seam.** A new module holds the six subcommands behind one entry: it takes the arguments and returns an exit code, writing what the human reads to an output it is given. Everything it touches outside itself is passed in: the command that runs the server, the folder holding its records, the port, how to open a URL, how to read the tools' state and the branch. The executable declared in `package.json` (`bin`, named `forgequor`) is a thin shell that reads `.env` the way `npm start` does and calls the launcher with the real values.
- **What runs.** The launcher starts the same entry point as `npm start` (database, migrations, UI build, server), through `tsx` directly rather than through `npm`, from the linked checkout, detached from the terminal and in its own process group. The startup work already done by the server (PostgreSQL through Docker Compose, UI build) is not duplicated in the launcher.
- **Records.** Under `~/.forgequor/` (where the worktrees already live): a PID file for the server it started, and the current log (`forgequor.log`). The server's standard output and errors are appended to it.
- **Log archiving.** The current log is archived to a dated file in a `logs` folder next to it (one file per day, appended to when a day is archived twice) by copying it then emptying it, which works while the server keeps writing. This happens at each start (by the launcher, before the server starts) and at each local midnight while the server runs (by the server; the launcher tells it where the log is, the archives are next to it). An archive is dated by the log's last write, not by the moment of archiving, so a day's lines land in that day's file. Archives older than `FORGEQUOR_LOG_DAYS` days (default 14) are deleted at the same moments. No compression. A server started by `npm start` (no log file) does nothing.
- **Who is running.** "Running" means the PID file names a live process *and* Forgequor answers its health route on the port. A PID file whose process is gone is outdated and removed. A health answer with no live PID file means a Forgequor the command did not start; a port that answers something else, or refuses the health route, is "taken by something else". Telling them apart uses the existing health route, which already returns the tools' state.
- **Start.** Wait for the health route to answer, up to two minutes (the server starts PostgreSQL and builds the UI first). If the process exits or the wait runs out, print the last 20 lines of the log and exit with failure; a process still alive after the timeout is stopped.
- **Stop.** Send `SIGTERM` to the server's process group; the server already ends the Agents' and Checks' process groups when it exits. Wait up to 15 seconds, then send `SIGKILL` to the group and warn that Agents may have survived (the Icebox already holds "surviving process groups after a hard crash"). Remove the PID file.
- **Status.** Prints running or not, PID, uptime, link, branch, and the tools' state read from the health route. Exit code 0 when running (by the command), 1 otherwise.
- **Logs.** Follows the current log file until interrupted.
- **Open.** Opens the link with the system's opener (`open` on macOS).
- **The address.** Links use `http://forgequor.localhost:<port>`. The server keeps listening on `127.0.0.1` only: Chromium resolves `*.localhost` to the loopback, so nothing changes in the server but the links. Port 80 (an address without a port) is not used, as it needs administrator rights.
- **Favicon.** A small icon drawn from the emblem (anvil, cube, blue and orange, per `docs/BRAND_IDENTITY.md`), served with the UI and declared in its page.
- **Exit codes.** 0 on success, including the "already running" start and the "not running" stop; 1 on any failure. Messages are short English sentences, consistent with the startup messages of `npm start`.

## Testing Decisions

- Good tests drive the launcher through its one entry, with arguments in and exit code and printed text out, and check observable effects: a process running or gone, files present or not. They never assert on internal helpers or call order.
- The launcher is tested with a fake server: a tiny script that answers the health route on a free port (with a configurable delay, a failure mode that exits at once, and a mode that answers as "not Forgequor"), a temporary records folder, and a recorded URL opener. Cases: start then status then stop; start twice; stop when not running; outdated PID file, also a live PID that is not the server (recycled, checked by its command line, never stopped); stop waiting for the whole process group; a foreign Forgequor on the port (start and stop refuse, status reports it); something else on the port; a server that exits during start (last log lines shown, exit 1); a server that never answers (timeout); a server that ignores `SIGTERM` (forced stop and warning); the log archived to the day's file and emptied on the next start, archives older than the retention deleted, newer ones kept; open prints a warning when not running and still opens; help and unknown subcommands.
- The server's daily archiving is tested through the same archiving module the launcher uses, with a temporary folder and a fixed clock (copy, empty, append to the same day, delete past the retention, nothing when no log file is configured); the Forge's daily timer itself follows the prior art of the Archived Runs purge.
- The thin executable, the favicon and the `forgequor.localhost` address are checked by hand: `npm link`, `forgequor start` from another folder, the link opened in Brave, the bookmark showing the favicon, `forgequor stop`.
- Prior art: the startup tests under `tests/startup/` for reading settings; the Forge tests that start real processes and check their process groups end (Checks and Runners) for the process-group behaviour.

## Out of Scope

- The backend and the UI in Docker images (dropped during the grilling, recorded in the Icebox).
- A macOS service (launchd), start at login, or restarting Forgequor automatically after a crash.
- `forgequor update` (pull, install, restart): too risky when the checkout is on a branch.
- An address without a port, and browsers that do not resolve `*.localhost` (only Chromium-based browsers are targeted).
- Preventing two Forgequors on the same database when they use different ports (a database lock); the port check covers the usual case.
- Windows and Linux; macOS is the only target, though nothing here should prevent them later.

## Further Notes

- `npm start` stays the way to work on Forgequor in the foreground, and the dogfooding flow is unchanged.
- Because the command runs the linked checkout as it is, a `forgequor restart` after merging and pulling is how the human moves to a new version.
