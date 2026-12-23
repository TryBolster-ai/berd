/* What the editor forgets when rows or columns are put in or taken out.

   After taking some out, charts went on reading the old places, so they showed other
   numbers under the same title, and there were more columns that stay in view than
   before. After putting some in, a chart got the new numbers and kept its old labels, so
   those stood under the wrong bars. All of it is put right here, in the same step for
   undo, for people and for agents. Moving only a few cells down or to the right is left
   to the editor. */

const GONE = "#REF!";

/** Where rows or columns are after others were put in. Those in the middle belong to
    them, those right behind the last one do not. */
export const grow = ([first, last], at, count) => [
  at <= first ? first + count : first,
  at <= last ? last + count : last,
];

/** Where a row or column is after some were taken out.
    @returns [first, last], or null when all of it is gone. Counted from 0. */
export function shrink([first, last], from, to) {
  const count = to - from + 1;
  if (first >= from && last <= to) return null;
  const move = (at, ifGone) => {
    if (at < from) return at;
    return at > to ? at - count : ifGone;
  };
  return [move(first, from), move(last, from - 1)];
}

/** @param core the editor, see engine.js
    @param frame the window that the editor runs in */
export function mendLines({ core, frame }) {
  const { AscCommon: common, AscCommonExcel: cells, Asc: names } = frame;
  const { Worksheet } = cells;
  const box = (c1, r1, c2, r2) => new names.Range(c1, r1, c2, r2);

  /** Such as "Plan!$B$2:$B$9", or several of those in brackets. */
  const moved = (text, sheet, change) =>
    text.replace(
      /((?:'(?:[^']|'')+'|[^'!,()]+)!)(\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?)/g,
      (all, name, range) => {
        const own = name.slice(0, -1).replace(/^'|'$/g, "").replace(/''/g, "'");
        const box =
          own === sheet.getName() && sheet.getRange2(range)?.getBBox0();
        if (!box) return all;
        const now = change(box);
        return now ? `${name}${now.getAbsName()}` : GONE;
      },
    );

  const mendCharts = (sheet, change) => {
    const all = [
      new cells.Range(sheet, 0, 0, common.gc_nMaxRow0, common.gc_nMaxCol0),
    ];
    const refs = [];
    core.wbModel.handleDrawings((drawing) => {
      drawing.collectIntersectionRefs?.(all, refs);
    });
    for (const ref of refs) {
      const now = typeof ref.f === "string" && moved(ref.f, sheet, change);
      if (now && now !== ref.f) ref.setF(now);
    }
    if (refs.length > 0) core.wb.recalculateDrawingObjects(null, false);
  };

  /** The editors of the others count the rows and columns that stay in view by
      themselves, and undo does it once more. So what it was and what it is now go into
      the list, before and after.
      @returns {columns, rows}, or null when nothing stays in view */
  const frozenIn = (sheet) => {
    const { topLeftFrozenCell: pane } = sheet.getSheetView()?.pane ?? {};
    return pane ? { columns: pane.getCol0(), rows: pane.getRow0() } : null;
  };
  const freeze = (sheet, { columns, rows }) =>
    core.wb
      .getWorksheet(sheet.getIndex())
      ._updateFreezePane(columns, rows, true);
  const without = (count, from, to) =>
    count === 0 ? 0 : (shrink([0, count - 1], from, to)?.[1] ?? -1) + 1;

  /** Before the editor does the same for some of what a chart reads. */
  const { Workbook } = cells;
  const { handleChartsOnMoveRange } = Workbook.prototype;
  Workbook.prototype.handleChartsOnMoveRange = function (from, to, isColumns) {
    const { c1, r1, c2, r2 } = from.bbox;
    const isLines = isColumns
      ? r1 === 0 && r2 === common.gc_nMaxRow0
      : c1 === 0 && c2 === common.gc_nMaxCol0;
    if (isColumns === undefined || !isLines)
      return handleChartsOnMoveRange.call(this, from, to, isColumns);
    if (!common.History.CanAddChanges()) return;
    mendCharts(from.worksheet, (now) => {
      if (isColumns) {
        const [first, last] = grow(
          [now.c1, now.c2],
          c1,
          to.bbox.c2 - to.bbox.c1,
        );
        return box(first, now.r1, last, now.r2);
      }
      const [first, last] = grow([now.r1, now.r2], r1, to.bbox.r2 - to.bbox.r1);
      return box(now.c1, first, now.c2, last);
    });
  };

  /** @param change what is right for charts and what stays in view, when given */
  const wrap = (name, change) => {
    const act = Worksheet.prototype[name];
    Worksheet.prototype[name] = function (from, to, ...more) {
      const { bUndoChanges, bRedoChanges } = this.workbook;
      const isOwn =
        !bUndoChanges && !bRedoChanges && common.History.CanAddChanges();
      if (!isOwn) return act.call(this, from, to, ...more);
      common.History.Create_NewPoint();
      common.History.StartTransaction();
      try {
        const frozen = frozenIn(this);
        if (frozen) freeze(this, frozen);
        // First, as long as the charts still find what they read.
        if (change) mendCharts(this, change.box(from, to));
        const result = act.call(this, from, to, ...more);
        if (change && frozen) freeze(this, change.frozen(frozen, from, to));
        return result;
      } finally {
        common.History.EndTransaction();
      }
    };
  };
  // After these, the editor does the rest itself.
  wrap("insertColsBefore");
  wrap("insertRowsBefore");
  wrap("removeCols", {
    box:
      (from, to) =>
      ({ c1, r1, c2, r2 }) => {
        const now = shrink([c1, c2], from, to);
        return now && box(now[0], r1, now[1], r2);
      },
    frozen: ({ columns, rows }, from, to) => ({
      columns: without(columns, from, to),
      rows,
    }),
  });
  wrap("removeRows", {
    box:
      (from, to) =>
      ({ c1, r1, c2, r2 }) => {
        const now = shrink([r1, r2], from, to);
        return now && box(c1, now[0], c2, now[1]);
      },
    frozen: ({ columns, rows }, from, to) => ({
      columns,
      rows: without(rows, from, to),
    }),
  });
}
