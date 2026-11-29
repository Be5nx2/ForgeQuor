// A stand-in for the Forgequor server in launcher tests: answers the health route on the port in argv[2].
import { createServer } from "node:http";

const port = Number(process.argv[2]);
const server = createServer((req, res) => {
  if (req.url === "/api/health") {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ tools: [] }));
  } else {
    res.statusCode = 404;
    res.end();
  }
});
server.listen(port, "127.0.0.1", () => console.log(`fake server on ${port}`));
process.on("SIGTERM", () => process.exit(0));
