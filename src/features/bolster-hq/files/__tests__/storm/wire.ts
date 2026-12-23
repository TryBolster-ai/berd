import http from "node:http";
import type { AddressInfo } from "node:net";

/** How often a request gets lost on its way there, and an answer on its way back. */
const LOST_THERE = 0.03;
const LOST_BACK = 0.03;
const SLOWEST_MS = 25;

export type Wire = Awaited<ReturnType<typeof layWire>>;

/**
 * The connection between one browser and HQ, for a test that has several browsers in one
 * program. It loses things now and then, and can be cut.
 *
 * Signs in as its person, because all browsers of a test share one place for tokens.
 */
export async function layWire(hq: string, token: string, random: () => number) {
  let cut = false;
  let isCalm = false;
  const loses = (often: number) => !isCalm && random() < often;
  const open = new Set<http.ServerResponse>();

  const pass = (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    body: Buffer,
  ) => {
    const isLive = req.url?.startsWith("/api/v1/events");
    const losesAnswer = !isLive && loses(LOST_BACK);
    const on = http.request(
      `${hq}${req.url}`,
      {
        method: req.method,
        headers: { ...req.headers, authorization: `Bearer ${token}` },
      },
      (answer) => {
        if (losesAnswer) {
          answer.resume();
          res.destroy();
          return;
        }
        res.writeHead(answer.statusCode ?? 500, answer.headers);
        answer.on("error", () => res.destroy());
        answer.pipe(res);
      },
    );
    on.on("error", () => res.destroy());
    res.on("close", () => on.destroy());
    on.end(body);
  };

  const server = http.createServer((req, res) => {
    open.add(res);
    res.on("close", () => open.delete(res));
    const parts: Buffer[] = [];
    req.on("data", (part) => parts.push(part));
    req.on("error", () => {});
    req.on("end", () =>
      setTimeout(() => {
        if (cut || loses(LOST_THERE)) res.destroy();
        else pass(req, res, Buffer.concat(parts));
      }, random() * SLOWEST_MS),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    cut() {
      cut = true;
      for (const res of open) res.destroy();
    },
    mend() {
      cut = false;
    },
    /** From now on everything arrives. */
    calm() {
      cut = false;
      isCalm = true;
    },
    close() {
      cut = true;
      server.closeAllConnections();
      server.close();
    },
  };
}
