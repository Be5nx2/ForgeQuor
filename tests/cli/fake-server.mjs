// A stand-in for the Forgequor server in launcher tests: `node fake-server.mjs <port> [mode]`.
// Modes: normal (default), other (HTTP 200 with other JSON), tcp (plain listener), exit (logs then exits),
// silent (alive, no listener), ignoreterm (normal, but ignores SIGTERM).
import { createServer as httpServer } from "node:http";
import { createServer as tcpServer } from "node:net";

const port = Number(process.argv[2]);
const mode = process.argv[3] ?? "normal";
console.log(`log file env: ${process.env.FORGEQUOR_LOG_FILE}`);

if (mode === "exit") {
  for (let i = 1; i <= 25; i++) console.log(`logline-${String(i).padStart(2, "0")}`);
  process.exit(3);
}
if (mode === "silent") {
  console.log("fake server silent");
  setInterval(() => {}, 1000);
} else if (mode === "tcp") {
  tcpServer((s) => s.destroy()).listen(port, "127.0.0.1", () => console.log(`fake tcp on ${port}`));
} else {
  const server = httpServer((req, res) => {
    if (req.url === "/api/health") {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify(
          mode === "other"
            ? { hello: "world" }
            : {
                tools: [
                  { tool: "claude", status: "ok", detail: "Claude Code authenticated." },
                  { tool: "gh", status: "unauthenticated", detail: "Run `gh auth login`." },
                ],
              },
        ),
      );
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  server.listen(port, "127.0.0.1", () => console.log(`fake server on ${port}`));
}
process.on("SIGTERM", () => {
  if (mode !== "ignoreterm") process.exit(0);
});
