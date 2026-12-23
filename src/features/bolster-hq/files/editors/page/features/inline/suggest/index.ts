import type { PageFeature } from "../../types";
import { mentionSources } from "../mentions/sources";
import { EmojiPopup, openEmojiPicker } from "./EmojiPopup";
import { emojiSource } from "./emojiSource";
import { SuggestMenu } from "./SuggestMenu";
import { Suggest } from "./suggest";

/** The lists that open while typing, for mentions and emoji. */
export const suggest: PageFeature = {
  extensions: (page) =>
    page.readOnly
      ? []
      : [
          Suggest.configure({
            page,
            sources: [...mentionSources, emojiSource],
          }),
        ],
  Overlay: SuggestMenu,
};

export const emoji: PageFeature = {
  Overlay: EmojiPopup,
  slash: [
    {
      key: "emoji",
      label: "Emoji",
      detail: "Or type a colon and a word",
      icon: "smile",
      group: "In the text",
      aliases: ["smiley", "icon", ":"],
      typed: ":",
      run: openEmojiPicker,
    },
  ],
};
