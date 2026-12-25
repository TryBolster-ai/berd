/** The path of a file in the project, for the person and for the message to the agent. Of one
    that lies elsewhere it is only the name: the rest says how this person's folders are
    called. */
export const pathIn = (folder: string, path: string) =>
  folder && path.startsWith(`${folder}/`)
    ? path.slice(folder.length + 1)
    : (path.split("/").at(-1) ?? path);
