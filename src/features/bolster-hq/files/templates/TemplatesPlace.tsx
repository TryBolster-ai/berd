import { useEffect, useRef } from "react";
import { FaIcon } from "../../components/FaIcon";
import { SEARCH_ID } from "../drive/SearchBox";
import { useDrive } from "../drive/useDrive";
import { useDriveKeys } from "../drive/useDriveKeys";
import { newFrom } from "./actions";
import { NewTemplate } from "./NewTemplate";
import { TemplateCards } from "./TemplateCards";
import { useTemplates } from "./useTemplates";

const TOP = { parentId: null };

/** Every template there is, in the Drive. The only place that has the company's own,
    where they are used, changed, shared and thrown away. No list of files and no search
    has them, or an empty form would stand between the real projects. */
export function TemplatesPlace() {
  const query = useDrive((s) => s.query);
  const visit = useDrive((s) => s.visit);
  const templates = useTemplates({ query });
  const root = useRef<HTMLDivElement>(null);
  // The same keys as in a list, such as "/" for the search. There are no files to
  // choose, so all others do nothing.
  useDriveKeys({ files: [], columns: 1, goUp: null, to: null });
  // biome-ignore lint/correctness/useExhaustiveDependencies: each time someone goes on from the search box
  useEffect(() => {
    if (document.activeElement?.id === SEARCH_ID)
      root.current?.querySelector<HTMLElement>(".b-template-pick")?.focus();
  }, [visit]);
  return (
    <div
      ref={root}
      className="flex-1 min-h-0 overflow-y-auto b-scroll px-3 sm:px-6 pt-3 pb-8"
    >
      <TemplateCards
        templates={templates}
        isManaged
        query={query}
        none={<NoneYet />}
        onPick={(id) => void newFrom(id, TOP)}
      />
    </div>
  );
}

function NoneYet() {
  return (
    <div
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-(--b-radius-card) px-4 py-3.5"
      style={{ border: "1.5px dashed var(--b-line-input)" }}
    >
      <p className="b-template-note min-w-60 flex-1">
        Keep a page or database you like as a template: choose “Save as
        template” in its menu. Or write one from scratch.
      </p>
      <NewTemplate>
        <button type="button" className="b-btn b-btn-secondary">
          <FaIcon name="plus" className="w-3.5 h-3.5" />
          New template
        </button>
      </NewTemplate>
    </div>
  );
}
