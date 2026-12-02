import http from "node:http";

const open: http.Server[] = [];

/** Start a server on a free port and return its base URL. Closed by closeAll(). */
export function start(server: http.Server): Promise<string> {
  open.push(server);
  return new Promise((resolve) => {
    server.listen(0, () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve(`http://localhost:${port}`);
    });
  });
}

export function closeAll(): void {
  for (const s of open.splice(0)) s.close();
}
