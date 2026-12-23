/** Views let go of a column that goes or gets another type. This brings back what they
    said about it. */
const viewsWith = (props, column) =>
  props.views
    .filter((v) => JSON.stringify(v).includes(column))
    .map(({ id, filter, sorts, group, columns, order, date, cover }) => ({
      do: "view.change",
      id,
      set: { filter, sorts, group, columns, order, date, cover },
    }));

/** What a change with a `set` sets something in. */
const subjectOf = (props, change) => {
  const by = (list, id) => list?.find((x) => x.id === id);
  switch (change.do) {
    case "column.change":
      return by(props.columns, change.id);
    case "option.change":
      return by(by(props.columns, change.column)?.options, change.id);
    case "view.change":
      return by(props.views, change.id);
    case "view.column":
      return by(props.views, change.id)?.columns[change.column];
    default:
      return undefined;
  }
};

/**
 * Leaves out of `changes` what someone else set since, so that taking back or
 * repeating something never undoes the work of another person.
 *
 * @param left the settings as this person last left them
 * @param now the settings as they are
 */
export function withoutOthers(changes, left, now) {
  const same = (a, b) =>
    JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return changes.flatMap((change) => {
    if (!change.set) return [change];
    const [then, is] = [left, now].map((props) => subjectOf(props, change));
    const set = Object.fromEntries(
      Object.entries(change.set).filter(([k]) => same(then?.[k], is?.[k])),
    );
    return Object.keys(set).length > 0 ? [{ ...change, set }] : [];
  });
}

/**
 * The changes that take a change back, worked out before it is made. Only what the
 * change was about goes back.
 */
export function undoOf(props, change) {
  const after = (list, id) => {
    const at = list.findIndex((x) => x.id === id);
    return list[at + 1]?.id ?? null;
  };
  const was = (thing, set) =>
    Object.fromEntries(
      Object.keys(set ?? {}).map((k) => [k, thing?.[k] ?? null]),
    );
  const columnBy = (id) => props.columns.find((c) => c.id === id);
  const viewBy = (id) => props.views.find((v) => v.id === id);
  switch (change.do) {
    case "column.add":
      return [{ do: "column.remove", id: change.column.id }];
    case "column.remove":
      return [
        { do: "column.restore", id: change.id },
        ...viewsWith(props, change.id),
      ];
    case "column.restore":
      return [{ do: "column.remove", id: change.id }];
    case "column.change":
      return [
        {
          do: "column.change",
          id: change.id,
          set: was(columnBy(change.id), change.set),
        },
      ];
    case "column.put":
      return [
        { do: "column.put", column: columnBy(change.column.id) },
        ...viewsWith(props, change.column.id),
      ];
    case "column.move":
      return change.view
        ? [
            {
              do: "view.change",
              id: change.view,
              set: { order: viewBy(change.view)?.order ?? null },
            },
          ]
        : [
            {
              do: "column.move",
              id: change.id,
              before: after(props.columns, change.id),
            },
          ];
    case "option.add":
      return [
        { do: "option.remove", column: change.column, id: change.option.id },
      ];
    case "option.change": {
      const option = columnBy(change.column)?.options?.find(
        (o) => o.id === change.id,
      );
      return [{ ...change, set: was(option, change.set) }];
    }
    case "option.move":
      return [
        {
          ...change,
          before: after(columnBy(change.column)?.options ?? [], change.id),
        },
      ];
    case "option.remove": {
      const options = columnBy(change.column)?.options ?? [];
      const option = options.find((o) => o.id === change.id);
      return [
        { do: "option.add", column: change.column, option },
        {
          do: "option.move",
          column: change.column,
          id: change.id,
          before: after(options, change.id),
        },
      ];
    }
    case "view.add":
      return [{ do: "view.remove", id: change.view.id }];
    case "view.remove":
      return [
        {
          do: "view.add",
          view: viewBy(change.id),
          before: after(props.views, change.id),
        },
      ];
    case "view.change":
      return [{ ...change, set: was(viewBy(change.id), change.set) }];
    case "view.column":
      return [
        {
          ...change,
          set: was(viewBy(change.id)?.columns[change.column], change.set),
        },
      ];
    case "view.move":
      return [{ ...change, before: after(props.views, change.id) }];
    default:
      return [];
  }
}
