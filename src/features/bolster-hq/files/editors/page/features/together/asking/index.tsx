import { ToolButton } from "../../../../../../chat/FormatBar";
import { keyName } from "../../../../../drive/keyNames";
import { unitAt } from "../../blocks/model/units";
import { wholeUnits } from "../../blocks/select/chosen";
import type { PageFeature } from "../../types";
import { ofUnits } from "./about";
import { AskBox } from "./AskBox";
import { AskKeys } from "./AskKeys";
import { openAsking } from "./asking";

const KEYS = "Mod+J";

/** An agent that writes in the text: a space on an empty line, "/ask", or the button
    above selected text. For questions about the whole file there is its chat. */
export const asking: PageFeature = {
  extensions: (page) => (page.readOnly ? [] : [AskKeys(page)]),
  slash: [
    {
      key: "ask",
      label: "Ask an agent",
      detail: "Write or change something here",
      icon: "sparkles",
      group: "Agent",
      aliases: ["ai", "agent", "ask", "write", "claude"],
      typed: "Space",
      run: (editor, page) => {
        openAsking(editor, page);
      },
    },
  ],
  blockMenu: ({ editor, page, pos }) =>
    page.readOnly
      ? []
      : [
          {
            label: "Ask an agent",
            icon: "sparkles",
            keys: keyName(KEYS),
            onSelect: () => {
              const chosen = wholeUnits(editor.state);
              const one = unitAt(editor.state.doc, pos);
              const units = chosen.some((u) => u.pos === pos)
                ? chosen
                : one
                  ? [one]
                  : [];
              openAsking(editor, page, ofUnits(units));
            },
          },
        ],
  Tools: ({ editor, page }) =>
    page.readOnly ? null : (
      <ToolButton
        icon="sparkles"
        label="Ask an agent"
        shortcut={keyName(KEYS)}
        onClick={() => openAsking(editor, page)}
      />
    ),
  Overlay: AskBox,
};
