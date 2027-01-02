import net from "node:net";

/**
 * Opens an ephemeral local TCP port forwarded through an SSH bastion host to
 * `targetHost:targetPort`. Call `close()` when the query or test finishes.
 */
export async function openSshTunnel({
  sshHost,
  sshPort = 22,
  sshUsername,
  sshPassword,
  sshPrivateKey,
  targetHost,
  targetPort,
}) {
  if (!sshHost || !sshUsername) {
    throw new Error("SSH tunnel requires host and username");
  }
  const { Client: SshClient } = await import("ssh2");
  const ssh = new SshClient();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("SSH tunnel connection timed out")),
      15_000,
    );
    ssh
      .once("ready", () => {
        clearTimeout(timer);
        resolve();
      })
      .once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      })
      .connect({
        host: sshHost,
        port: Number(sshPort) || 22,
        username: sshUsername,
        ...(sshPrivateKey
          ? { privateKey: sshPrivateKey }
          : sshPassword
            ? { password: sshPassword }
            : {}),
        readyTimeout: 15_000,
        // A statement can take minutes, and sends nothing until it is done.
        keepaliveInterval: 15_000,
      });
  });

  const server = net.createServer((socket) => {
    ssh.forwardOut(
      socket.remoteAddress || "127.0.0.1",
      socket.remotePort || 0,
      targetHost,
      Number(targetPort),
      (err, stream) => {
        if (err) {
          socket.destroy(err);
          return;
        }
        socket.pipe(stream).pipe(socket);
      },
    );
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const addr = server.address();
  const localPort = typeof addr === "object" && addr ? addr.port : 0;

  return {
    localHost: "127.0.0.1",
    localPort,
    async close() {
      await new Promise((resolve) => server.close(() => resolve()));
      ssh.end();
    },
  };
}
