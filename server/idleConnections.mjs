/* AWS's load balancer keeps a connection that nobody uses for 60 seconds. */
const LONGER_MS = 65_000;

/** Leaves it to the other side to close a connection that is idle.
    Node closes it after 5 seconds. When the load balancer sent the next request in that
    very moment, somebody saw "502 Bad Gateway" now and then, with nothing wrong. */
export function keepIdle(server) {
  server.keepAliveTimeout = LONGER_MS;
  return server;
}
