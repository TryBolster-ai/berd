import type { FileVersion } from "../../types";
import { useNames } from "../people";

/* What an agent wrote is kept as "agent:" and the person who asked for it. See
   server/files/pages.mjs. */
const AGENT = "agent:";

export const personIn = (writer: string) =>
  writer.startsWith(AGENT) ? writer.slice(AGENT.length) : writer;

/** Who worked on a version, as the page itself has them. */
export const writersIn = ({ kind, authors }: FileVersion) =>
  kind === "agent" ? authors.map((id) => AGENT + id) : authors;

/** A writer in a sentence. Never only the person, who may not have read it yet. */
export function useWriterName() {
  const { nameOf } = useNames();
  return (writer: string) =>
    writer.startsWith(AGENT)
      ? `an agent for ${nameOf(personIn(writer))}`
      : nameOf(writer);
}
