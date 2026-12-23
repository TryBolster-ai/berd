import { fileOf } from "../../../useFiles";
import { offerWords } from "./offerWords";
import { syncPage } from "./pageSync";
import { unsentPages } from "../../../unsentPages";

let sending: Promise<void> | null = null;

/** Sends what was written in pages that are not open any more. */
export function sendLeftovers() {
  sending ??= (async () => {
    for (const fileId of unsentPages.list()) {
      const sync = syncPage(fileId, {
        canWrite: true,
        tell: () => {},
        onLost: (doc, err) =>
          offerWords(
            fileOf(fileId) ?? { kind: "page", title: "A page", ext: "" },
            doc,
            err,
          ),
      });
      await sync.flush();
      sync.close();
    }
  })().finally(() => {
    sending = null;
  });
  return sending;
}
