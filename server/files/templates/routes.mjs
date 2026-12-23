const pick = (body, names) =>
  Object.fromEntries(names.filter((n) => n in body).map((n) => [n, body[n]]));

const text = (value) => (typeof value === "string" ? value : null);

/** What `start` answered and the browser sends back, with nothing else in it. All of it
    is checked again where it is used: a version has to be one of this page, and a file
    has to be in it. */
const whatWasDone = ({ before, after, started }) => ({
  before: String(before),
  after: String(after),
  started: {
    made: [started?.made ?? []].flat().map(String),
    looks: Object.fromEntries(
      Object.entries(
        pick(started?.looks ?? {}, ["title", "icon", "cover"]),
      ).map(([name, value]) => [name, text(value)]),
    ),
  },
});

/**
 * `/api/v1/files/templates` and `/api/v1/files/:id/template`. Returns null for anything
 * else.
 */
export async function handleTemplateRoute({
  method,
  userId,
  id,
  sub,
  readBody,
  files: { templates, changes, tree },
}) {
  const made = async (fileId) => ({ file: await tree.get(userId, fileId) });

  switch (`${method} ${id === "templates" ? "all" : sub}`) {
    // Those that come with HQ. The company's own are in the list of files.
    case "GET all":
      return { templates: templates.ready() };
    // A new file from one, whether it is a file or came with HQ.
    case "POST all": {
      const { template, ...input } = pick(await readBody(), [
        "template",
        "title",
        "parentId",
        "access",
        "today",
      ]);
      return made(await templates.use(userId, template, input));
    }
    // Keeps a file as a template.
    case "POST ":
      return made(await templates.save(userId, id));
    // Fills this empty page from one, and takes that back.
    case "POST start": {
      const input = pick(await readBody(), ["template", "today"]);
      const done = await templates.start(userId, id, input);
      return { ...(await made(id)), done };
    }
    case "POST undo":
      await changes.undo(userId, id, whatWasDone(await readBody()));
      return made(id);
    default:
      return null;
  }
}
