import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import type { FileDialog } from "../drive/dialogs";
import { fillFrom, newFrom } from "./actions";
import { TemplateCards } from "./TemplateCards";
import { useTemplates } from "./useTemplates";

/** Asks which template to start from, and makes the file or fills the page. */
export function TemplatesDialog({
  dialog,
  onClose,
}: {
  dialog: Extract<FileDialog, { kind: "templates" }>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const fills = "fills" in dialog ? dialog.fills : null;
  const templates = useTemplates({ query, onlyPages: fills !== null });
  // Stays until the file is there, so that they see something going on.
  const pick = async (id: string, title: string) => {
    if ("fills" in dialog) await fillFrom(dialog.fills, id, title);
    else await newFrom(id, dialog.to);
    onClose();
  };
  return (
    <HqDialog title="Start from a template" onClose={onClose} wide>
      {/* Stays in view, over the cards. */}
      <div
        className="sticky top-0 z-10 pb-4"
        style={{ background: "var(--b-white)" }}
      >
        <FaIcon
          name="search"
          className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5"
          style={{ color: "var(--b-pitch-500)" }}
        />
        <input
          type="search"
          data-start-here
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            const [own] = templates.own;
            const first = own ?? templates.ready?.[0];
            if (e.key !== "Enter" || !query.trim() || !first) return;
            e.preventDefault();
            void pick(first.id, first.title);
          }}
          placeholder="Search templates"
          aria-label="Search templates"
          autoComplete="off"
          className="b-input h-8.5 w-full pl-8 [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      <TemplateCards
        templates={templates}
        query={query}
        onPick={(id, title) => void pick(id, title)}
      />
    </HqDialog>
  );
}
