/* What a spreadsheet says, for an agent to read.

   A row is one line, with the address of its first cell in front, as in
   "A2: March | 1,200 {=B2*2}". A small file is told whole. Of a long sheet the agent
   gets the first and last rows and what is in each column, and is told so: it must not
   take a part for everything. It has no way to ask for the other rows, but formulas can
   work with all of them. */

export function read() {
  /** Letters. Beyond this an answer takes long and gets worse. */
  const MOST = 60_000;
  const [FIRST_ROWS, LAST_ROWS] = [40, 10];
  const FEW_VALUES = 12;
  const MOST_LISTED = 30;

  const quoted = (text) =>
    /[|{}\n]|^\s|\s$/.test(text) ? JSON.stringify(text) : text;
  const listed = (list) =>
    list.length > MOST_LISTED
      ? `${list.slice(0, MOST_LISTED).join(", ")} and ${list.length - MOST_LISTED} more`
      : list.join(", ");

  /** @param above the formulas of the row before, to say "same" for a filled column */
  const lineOf = ({ row, cells }, above) => {
    const parts = [];
    let next = null;
    for (const { col, text, formula, pattern } of cells) {
      const same = formula && above.get(col) === pattern;
      const shows =
        quoted(text) + (formula ? ` {${same ? "same" : formula}}` : "");
      const gap = next === null ? 0 : col - next;
      if (next === null || gap > 3)
        parts.push(
          `${parts.length ? "   " : ""}${lettersOf(col)}${row}: ${shows}`,
        );
      else parts.push(`${" | ".repeat(gap + 1)}${shows}`);
      next = col + 1;
    }
    above.clear();
    for (const { col, pattern } of cells) if (pattern) above.set(col, pattern);
    return parts.join("");
  };
  const linesOf = (rows) => {
    const above = new Map();
    return rows.map((row) => lineOf(row, above));
  };

  /** What a long column has in it. */
  const columnFacts = (rows, bottom) => {
    const columns = new Map();
    for (const { row, cells } of rows)
      for (const cell of cells) {
        if (!columns.has(cell.col))
          columns.set(cell.col, { top: { row, ...cell }, cells: [] });
        columns.get(cell.col).cells.push({ row, ...cell });
      }
    return [...columns].map(([col, { top, cells }]) => {
      const rest = cells.slice(1);
      const numbers = rest.filter(({ number }) => number !== undefined);
      const said = [
        `${lettersOf(col)} "${quoted(top.text)}": ${rest.length} filled`,
      ];
      if (numbers.length > rest.length / 2) {
        const ordered = [...numbers].sort((a, b) => a.number - b.number);
        said.push(`from ${ordered[0].text} to ${ordered.at(-1).text}`);
        if (!numbers[0].isDate)
          said.push(
            `sum ${Number(numbers.reduce((sum, { number }) => sum + number, 0).toPrecision(12))}`,
          );
        if (numbers.length < rest.length)
          said.push(`${rest.length - numbers.length} are not numbers`);
      } else {
        const values = new Set(rest.map(({ text }) => text));
        said.push(
          values.size <= FEW_VALUES
            ? `values ${[...values].map(quoted).join(", ")}`
            : `${values.size} different values`,
        );
      }
      const formulas = rest.filter(({ formula }) => formula);
      if (formulas.length)
        said.push(
          `${formulas.length} formulas, such as ${formulas[0].formula}`,
        );
      const { row } = cells.at(-1);
      if (row < bottom) said.push(`ends in row ${row}`);
      return said.join(", ");
    });
  };

  const formatsOf = (name, rows, used) => {
    const row = rows.at(Math.floor(rows.length / 2))?.row ?? used.top;
    const found = [];
    for (
      let col = used.left;
      col <= Math.min(used.right, used.left + MOST_LISTED);
      col++
    ) {
      const format = Grid.formatOf(name, row, col);
      if (format && format !== "General")
        found.push(`${lettersOf(col)} ${format}`);
    }
    return found.length ? `Formats of row ${row}: ${found.join("; ")}` : null;
  };

  const factsOf = (sheet) => {
    const name = sheet.GetName();
    const about = Grid.about(name);
    const charts = sheet.GetAllCharts().map((chart, i) => {
      const title = chart.GetTitle()?.trim();
      return `${i + 1}. ${chart.GetChartType()}${title ? ` "${title}"` : ""} of ${Grid.sourceOf(name, i)}`;
    });
    const frozen = [
      about.frozenRows && `1:${about.frozenRows}`,
      about.frozenColumns && `A:${lettersOf(about.frozenColumns)}`,
    ].filter(Boolean);
    return [
      frozen.length && `Always in view: ${frozen.join(" and ")}`,
      about.hiddenRows.length && `Hidden rows: ${listed(about.hiddenRows)}`,
      about.hiddenColumns.length &&
        `Hidden columns: ${listed(about.hiddenColumns.map(lettersOf))}`,
      about.filter && `Filter on ${about.filter}`,
      about.tables.length &&
        `Tables: ${listed(about.tables.map((t) => `${t.name} ${t.range}`))}`,
      about.pivots.length &&
        `Pivot tables, which cannot be changed here: ${listed(about.pivots)}`,
      charts.length && `Charts: ${listed(charts)}`,
      about.merged.length && `Merged: ${listed(about.merged)}`,
      about.rules && `Colours by rule: ${about.rules}`,
      about.lists.length && `Only some values allowed: ${listed(about.lists)}`,
      about.notes.length &&
        `Notes: ${listed(about.notes.map((n) => `${n.at} ${JSON.stringify(n.text)}`))}`,
    ].filter(Boolean);
  };

  const sheets = Api.GetSheets();
  const active = Api.GetActiveSheet().GetName();
  const room = MOST / Math.max(1, sheets.length);
  const said = [
    "{…} is the formula behind a value. {same} is the one from the row above, moved down.",
  ];
  const selected = Api.GetSelection()?.GetAddress(false, false);
  if (selected) said.push(`They have ${selected} in ${active} selected.`);
  const names = Grid.names();
  if (names.length)
    said.push(`Names: ${listed(names.map((n) => `${n.name} = ${n.means}`))}`);

  for (const sheet of sheets) {
    const name = sheet.GetName();
    const used = Grid.used(name);
    const [isOpen, isHidden] = [name === active, !sheet.GetVisible()];
    const range =
      used &&
      `${lettersOf(used.left)}${used.top}:${lettersOf(used.right)}${used.bottom}`;
    said.push(
      "",
      `## ${name} (${[range ?? "empty", isOpen && "open now", isHidden && "hidden"].filter(Boolean).join(", ")})`,
      ...factsOf(sheet),
    );
    if (!used) continue;
    const rows = Grid.look(name, range);
    const formats = formatsOf(name, rows, used);
    if (formats) said.push(formats);
    const lines = linesOf(rows);
    const size = lines.reduce((sum, line) => sum + line.length + 1, 0);
    if (size <= room || rows.length <= FIRST_ROWS + LAST_ROWS) {
      said.push(...lines);
      continue;
    }
    // Wide rows count as well.
    let first = 0;
    for (let left = room / 2; first < FIRST_ROWS && left > 0; first++)
      left -= lines[first].length;
    said.push(
      `This sheet is too long to show whole. Here are its first ${first} and last ${LAST_ROWS} of ${rows.length} rows. You cannot see the others, so say that when it matters. Formulas, sorting, filters and rules work on all of them.`,
      ...columnFacts(rows, used.bottom).map((fact) => `Column ${fact}`),
      ...lines.slice(0, first),
      `… rows ${rows[first].row} to ${rows.at(-LAST_ROWS - 1).row} are left out …`,
      ...linesOf(rows.slice(-LAST_ROWS)),
    );
  }
  return said.join("\n");
}
