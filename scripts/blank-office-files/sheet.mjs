import { FONT, OFFICE, save, theme } from "./parts.mjs";

/* A spreadsheet with one empty sheet. */

const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
save(
  "xlsx",
  "xl/workbook.xml",
  {
    "xl/workbook.xml": [
      "spreadsheetml.sheet.main",
      `<workbook ${S} xmlns:r="${OFFICE}/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    "xl/worksheets/sheet1.xml": [
      "spreadsheetml.worksheet",
      `<worksheet ${S}><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultColWidth="13" defaultRowHeight="15"/><sheetData/></worksheet>`,
    ],
    "xl/styles.xml": [
      "spreadsheetml.styles",
      `<styleSheet ${S}><fonts count="1"><font><sz val="10"/><color theme="1"/><name val="${FONT}"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    ],
    "xl/theme/theme1.xml": ["theme", theme],
  },
  {
    "xl/workbook.xml": [
      ["worksheet", "worksheets/sheet1.xml"],
      ["styles", "styles.xml"],
      ["theme", "theme/theme1.xml"],
    ],
  },
);
