/* What a new document, spreadsheet and deck start from: server/files/blank. Made here
   and not in an office program, so that they hold nobody's name, licence or fonts, and
   so that a change to them can be read.

   Everything is in Arial, which Word, Excel, PowerPoint, Google and HQ's editors all
   have or have the same size of, so a page breaks in the same place everywhere.

   Run it after changing it: `node scripts/blank-office-files.mjs`. */

import "./blank-office-files/deck.mjs";
import "./blank-office-files/document.mjs";
import "./blank-office-files/sheet.mjs";
