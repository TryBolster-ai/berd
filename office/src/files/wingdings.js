/* What the letters of Wingdings are in ordinary letters.

   Word writes an arrow, a telephone or a ticked box as a letter of this font: "à" is an
   arrow and "(" a telephone. The font belongs to Microsoft and may not be passed on. The
   one HQ has for it only knows the usual bullets, so people saw an "à" in their text.

   Each line has the signs from the letter with that number on. A gap is left for signs
   that nobody else has, or that the font in HQ draws well. Those stay as they are. */

const FROM = {
  34: "✂✁👓🔔📖🕯☎✆✉",
  44: "📪📫📬📭📁📂📄",
  54: "⌛",
  60: "💾",
  62: "✇✍",
  65: "✌👌👍👎☜☞☝☟✋☺😐☹💣☠⚐",
  81: "✈☼💧❄",
  86: "✞",
  88: "✠✡☪☯ॐ☸♈♉♊♋♌♍♎♏♐♑♒♓",
  108: "●❍",
  114: "❒⬧⧫◆",
  120: "☒",
  122: "⌘❀✿❝❞",
  128: "⓪➀➁➂➃➄➅➆➇➈➉⓿➊➋➌➍➎➏➐➑➒➓",
  158: "·•",
  164: "◉◎❍",
  168: "◻",
  171: "★✶✴✹✵",
  177: "⌖⟡⌑",
  181: "✪✰🕐🕑🕒🕓🕔🕕🕖🕗🕘🕙🕚🕛",
  213: "⌫⌦",
  223: "←→↑↓↖↗↙↘⬅➔⬆⬇⬉⬈⬋⬊⇦⇨⇧⇩⬄⇳⬀⬁⬃⬂▭▫✗",
  253: "☒☑",
};

const SIGNS = new Map(
  Object.entries(FROM).flatMap(([from, signs]) =>
    [...signs].map((sign, i) => [Number(from) + i, sign]),
  ),
);

/** @param code the number of the letter, also as Word writes it, with 0xf000 added
    @returns null when it can stay */
export const signOf = (code) => SIGNS.get(code & 0xff) ?? null;
