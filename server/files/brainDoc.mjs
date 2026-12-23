import crypto from "node:crypto";

/* A document of the company brain, as a row of brain_docs. */

/** What a document says, as the page made of it does. */
export const markdownOf = (doc) =>
  [
    doc.summary,
    ...[
      ["Decisions", doc.decisions_json],
      ["Actions", doc.actions_json],
    ].map(([title, json]) => {
      const items = JSON.parse(json || "[]");
      return items.length
        ? `## ${title}\n\n${items.map((i) => `- ${i}`).join("\n")}`
        : "";
    }),
  ]
    .filter(Boolean)
    .join("\n\n");

/** Differs once someone changes the title or the words of a document. */
export const markOf = (doc) =>
  crypto
    .createHash("sha256")
    .update(`${doc.title}\n${markdownOf(doc)}`)
    .digest("hex");
