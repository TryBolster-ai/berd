import { cellsOf, wholeSheet } from "./address.js";

/* What cells do by themselves: change how they look, and take only some values. And
   notes. See sheet.js. */

export const RULE_STEPS = {
  highlight: {
    cells: wholeSheet,
    run: ({ sheet, range, when, value, value2, fill, color, bold, clear }) => {
      const where = sheetCalled(sheet);
      const cells = where.GetRange(range);
      const rules = cells.GetFormatConditions();
      if (clear) rules.Delete();
      if (!when) {
        if (!clear)
          throw new Error(`"highlight" needs "when", or "clear": true`);
        return `${range} in ${where.GetName()} has no colours by rule any more.`;
      }
      const formula = (v) => {
        const text = String(v);
        if (text.startsWith("=")) return text;
        const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text) ?? [];
        if (day) return `=DATE(${year},${month},${day})`;
        return typeof v === "number" || text === String(Number(text))
          ? `=${text}`
          : `="${text.replace(/"/g, '""')}"`;
      };
      const need = (v) => {
        if (v === undefined) throw new Error(`"${when}" needs "value"`);
        return v;
      };
      const compare = (how) => () =>
        rules.Add("xlCellValue", how, formula(need(value)));
      const words = (how) => () =>
        rules.Add("xlTextString", how, String(need(value)));
      const top = (isBottom) => () => {
        const rule = rules.AddTop10();
        rule.SetRank(Number(value ?? 10));
        if (isBottom) rule.SetTopBottom("xlTop10Bottom");
        return rule;
      };
      const rule = oneOf(
        {
          ">": compare("xlGreater"),
          ">=": compare("xlGreaterEqual"),
          "<": compare("xlLess"),
          "<=": compare("xlLessEqual"),
          "=": compare("xlEqual"),
          "<>": compare("xlNotEqual"),
          between: () =>
            rules.Add(
              "xlCellValue",
              "xlBetween",
              formula(need(value)),
              formula(need(value2)),
            ),
          contains: words("xlContains"),
          "does not contain": words("xlNotContains"),
          "starts with": words("xlBeginsWith"),
          empty: () => rules.Add("xlBlanksCondition"),
          error: () => rules.Add("xlErrorsCondition"),
          duplicate: () => {
            const rule = rules.AddUniqueValues();
            rule.SetDupeUnique("xlDuplicate");
            return rule;
          },
          top: top(false),
          bottom: top(true),
          "above average": () => rules.AddAboveAverage(),
          formula: () => {
            const text = String(need(value));
            const full = text.startsWith("=") ? text : `=${text}`;
            Grid.checkFormula(where.GetName(), full, `the rule for ${range}`);
            return rules.Add("xlExpression", null, full);
          },
          "color scale": () => rules.AddColorScale(3) && null,
          bars: () => rules.AddDatabar() && null,
        },
        when,
        "when",
      )();
      if (rule) {
        const isBare = !fill && !color && bold === undefined;
        if (fill || isBare) rule.SetFillColor(colorOf(fill ?? "#fde2e1"));
        if (color || isBare)
          rule.GetFont().SetColor(colorOf(color ?? "#9b1c1c"));
        if (bold !== undefined) rule.GetFont().SetBold(bold);
      }
      return `${range} in ${where.GetName()} changes colour by a rule now.`;
    },
  },
  allowOnly: {
    cells: wholeSheet,
    run: ({ sheet, range, kind, list, from, to, message }) => {
      const where = sheetCalled(sheet);
      const rule = where.GetRange(range).GetValidation();
      const what = oneOf(
        {
          list: "xlValidateList",
          "whole number": "xlValidateWholeNumber",
          number: "xlValidateDecimal",
          date: "xlValidateDate",
          anything: null,
        },
        kind,
        "kind",
      );
      // Takes away every rule in there, also of cells that had different ones.
      rule.Delete();
      if (!what) return `${range} in ${where.GetName()} takes anything now.`;
      const fresh = where.GetRange(range).GetValidation();
      if (kind === "list") {
        if (!list?.length)
          throw new Error(`"list" has the values, or cells like "Lists!A2:A9"`);
        const values = [list].flat().map(String);
        const isRange = values.length === 1 && /[A-Z]\$?\d*:/i.test(values[0]);
        if (!isRange && values.some((v) => v.includes(",")))
          throw new Error(
            "A value in a list cannot have a comma. Put the list in cells and name those",
          );
        fresh.Add(
          what,
          "xlValidAlertStop",
          "xlBetween",
          isRange ? `=${fullAddressOf(sheet, values[0])}` : values.join(","),
        );
      } else {
        const how =
          from === undefined
            ? "xlLessEqual"
            : to === undefined
              ? "xlGreaterEqual"
              : "xlBetween";
        const limits = [from, to].filter((v) => v !== undefined).map(String);
        if (limits.length === 0)
          throw new Error(`"${kind}" needs "from" or "to"`);
        const said = limits.map((v) => {
          const [year, month, day] = v.split("-");
          return kind === "date" && day ? `=DATE(${year},${month},${day})` : v;
        });
        fresh.Add(what, "xlValidAlertStop", how, ...said);
      }
      if (message) {
        fresh.SetErrorTitle("Not possible here");
        fresh.SetErrorMessage(message);
      }
      return `${range} in ${where.GetName()} only takes ${kind === "list" ? "values from a list" : `a ${kind}`} now.`;
    },
  },
  note: {
    cells: ({ sheet, cell }) => cellsOf(sheet, [cell]),
    run: ({ sheet, cell, text }) => {
      const where = sheetCalled(sheet);
      const there = where.GetRange(cell);
      if (!there.AddComment(text)) throw new Error("A note needs a text");
      return `Put a note at ${cell} in ${where.GetName()}.`;
    },
  },
};
