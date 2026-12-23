/* The live load balancer keeps a connection that nobody uses for 10 minutes: its
   `idle_timeout` in docs/BOLSTER_HQ_HANDOFF.md, raised from AWS's usual one minute for
   long answers of an AI. Whoever raises it further has to raise this as well. */
const LONGER_MS = 11 * 60_000;

/** Leaves it to the other side to close a connection that is idle.
    Node closes it after 5 seconds, and HQ did after 65 for a while, going by AWS's usual
    minute. When the load balancer sent the next request in that very moment, somebody saw
    "502 Bad Gateway" now and then, with nothing wrong. */
export function keepIdle(server) {
  server.keepAliveTimeout = LONGER_MS;
  return server;
}
