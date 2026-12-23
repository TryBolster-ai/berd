/* What happened to the columns of a database, for the history. */

/** Not their settings: those change all the time and take nothing away. */
export const columnDeeds = (before, now) => {
  const was = new Map(before.map((c) => [c.id, c]));
  const is = new Set(now.map((c) => c.id));
  return [
    ...now.flatMap((c) => {
      const old = was.get(c.id);
      if (!old) return [{ did: "added", name: c.name }];
      return [
        ...(old.name === c.name
          ? []
          : [{ did: "renamed", from: old.name, to: c.name }]),
        ...(old.type === c.type
          ? []
          : [{ did: "type", name: c.name, from: old.type, to: c.type }]),
      ];
    }),
    ...before
      .filter((c) => !is.has(c.id))
      .map((c) => ({ did: "removed", name: c.name })),
  ];
};

/** The names of those that are there in both with other settings or options. */
export const columnsSetUp = (before, now) => {
  const plain = ({ name: _name, ...settings }) => JSON.stringify(settings);
  const was = new Map(before.map((c) => [c.id, c]));
  return now
    .filter((c) => {
      const old = was.get(c.id);
      return old && old.type === c.type && plain(old) !== plain(c);
    })
    .map((c) => c.name);
};
