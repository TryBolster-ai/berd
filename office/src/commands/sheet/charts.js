import { wholeSheet } from "./address.js";

/* Charts, see sheet.js. */

export const CHART_STEPS = {
  addChart: {
    cells: wholeSheet,
    run: ({
      sheet,
      type,
      data,
      at,
      title,
      seriesInRows,
      width = 560,
      height = 320,
      across,
      up,
    }) => {
      const PIXEL = 9525;
      const where = sheetCalled(sheet);
      const kind = oneOf(
        {
          column: "bar",
          "stacked column": "barStacked",
          bar: "horizontalBar",
          "stacked bar": "horizontalBarStacked",
          line: "lineNormal",
          area: "area",
          "stacked area": "areaStacked",
          pie: "pie",
          doughnut: "doughnut",
          scatter: "scatter",
          "column and line": "comboBarLine",
        },
        type,
        "type",
      );
      Grid.calculate();
      const place = where.GetRange(at);
      const source = fullAddressOf(sheet, data);
      const [, own, cells] = /^'(.+)'!(.+)$/.exec(source);
      const from = sheetCalled(own.replace(/''/g, "'")).GetRange(cells);
      if (!Grid.hasNumbers(from.GetWorksheet().GetName(), cells))
        throw new Error(`There are no numbers in ${data} for a chart`);
      // As Excel and Google Sheets choose: twelve months in a row above four costs go
      // along the bottom, and are not twelve colours.
      const isWide = from.GetColumnsCount() > from.GetRowsCount();
      const chart = where.AddChart(
        source,
        seriesInRows ?? isWide,
        kind,
        2,
        width * PIXEL,
        height * PIXEL,
        place.GetCol() - 1,
        0,
        place.GetRow() - 1,
        0,
      );
      if (!chart)
        throw new Error(`The editor cannot make a ${type} chart of ${data}`);
      if (title) chart.SetTitle(title, 13);
      const isRound = kind === "pie" || kind === "doughnut";
      if (!isRound && across) chart.SetHorAxisTitle(across, 10);
      if (!isRound && up) chart.SetVerAxisTitle(up, 10);
      const series = chart.GetAllSeries().length;
      // One colour that the title already explains.
      chart.SetLegendPos(isRound || series > 1 ? "bottom" : "none");
      return `Added a ${type} chart of ${data} at ${at} in ${where.GetName()}, with ${series} series.`;
    },
  },
  removeChart: {
    cells: wholeSheet,
    run: ({ sheet, number }) => {
      const where = sheetCalled(sheet);
      if (!where.GetAllCharts()[number - 1])
        throw new Error(`${where.GetName()} has no chart ${number}`);
      Grid.removeChart(where.GetName(), number - 1);
      return `Took chart ${number} out of ${where.GetName()}.`;
    },
  },
};
