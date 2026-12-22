/* Passes messages between HQ and one mod's worker. The mod runs in a worker, not
   here, so a mod stuck in a loop never freezes HQ and can always be removed. */
let worker = null;

addEventListener("message", ({ source, data }) => {
  if (source !== parent) return;
  if (data.kind !== "start") {
    worker?.postMessage(data);
    return;
  }
  worker = new Worker(
    URL.createObjectURL(new Blob([data.program], { type: "text/javascript" })),
  );
  worker.onmessage = (event) => parent.postMessage(event.data, "*");
  worker.onerror = (event) =>
    parent.postMessage({ kind: "error", message: event.message }, "*");
});

parent.postMessage({ kind: "ready" }, "*");
