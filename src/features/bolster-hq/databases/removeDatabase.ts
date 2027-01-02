import { ask } from "../files/drive/dialogs";
import { tellProblem } from "../files/drive/tell";
import { DB_ENGINE_LABELS, type HqDatabase } from "./types";
import { databaseApi } from "./useDatabases";

/**
 * Takes a database out of HQ for everyone, after asking. Only its owner may.
 *
 * It says which one it is by where it is and whether HQ has a password for it, because
 * several can have the same name: each failed try to add one used to leave another. The
 * button on its page did not ask.
 */
export async function removeDatabase({
  id,
  name,
  engine,
  config,
  hasSecrets,
}: HqDatabase) {
  const at = config.host || config.filePath || config.region;
  const agreed = await ask({
    title: `Remove “${name}” from HQ?`,
    text: [
      `${DB_ENGINE_LABELS[engine]}${at ? ` at ${at}` : ""}, ${hasSecrets ? "with a saved password" : "with no password saved"}.`,
      "It goes for everyone, and the scripts that each of them has for it. The database itself stays as it is.",
    ],
    confirm: "Remove",
    danger: true,
  });
  if (agreed) await databaseApi.remove(id).catch(tellProblem);
}
