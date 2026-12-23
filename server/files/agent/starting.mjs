import { isEmptyPage } from "../../shared/page/format.mjs";
import { FileError } from "../errors.mjs";

/* Beside a page that is still empty, the agent can start it from a template, as the
   person themselves can. It chooses one, sees the page with the template in it in the
   next round, and fills in what it knows there. So "a brief for the new app" looks like
   the briefs of the company, with a board for the tasks, and not like whatever a model
   thinks a brief is. */

/** How many are named. Those of the company come first. */
const MOST = 40;

/** What the model is told of the templates, and nothing when there is no use for them:
    there is something in the page, or it may only suggest. */
export async function offerTemplates(
  templates,
  userId,
  { seen, edits, suggestion },
) {
  if (edits !== "page" || suggestion || !isEmptyPage(seen)) return "";
  const list = (await templates.all(userId))
    .filter((t) => t.kind === "page")
    .slice(0, MOST);
  return `The page is empty. If what they ask for is what one of these templates is for, start from it: write only <start_from>its id</start_from> and no reply. You then get the page with the template in it, and fill in what you know, take out what does not fit, and leave the rest for them. Otherwise write the page yourself, without a word about templates.
${list.map((t) => `- ${t.id}: "${t.title}"${t.about ? `, ${t.about}` : ""}`).join("\n")}`;
}

/** Puts the chosen one in the page. */
export async function startFrom(templates, userId, file, { id, offered }) {
  if (!offered)
    throw new FileError(
      "This page cannot start from a template now. Write in it yourself",
    );
  return templates.start(userId, file.id, { template: id });
}
