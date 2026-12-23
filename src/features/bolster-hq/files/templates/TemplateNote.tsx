import { FaIcon } from "../../components/FaIcon";
import { isCompanyTemplate } from "../drive/places";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";
import { newFrom } from "./actions";

/** Says of an open template that it is one, so that nobody fills in the form itself in
    the place of a copy. */
export function TemplateNote({ file }: { file: HqFile }) {
  const isTemplate = useFiles((s) => isCompanyTemplate(s.files, file));
  if (!isTemplate || file.trashed) return null;
  const kind = file.kind === "database" ? "databases" : "pages";
  return (
    <div
      role="note"
      className="flex items-center gap-2.5 px-4 py-1.5 text-sm"
      style={{ background: "var(--b-cement-200)", color: "var(--b-pitch-700)" }}
    >
      <FaIcon name="penTool" className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1">
        This is a template. New {kind} start as a copy of it.
      </span>
      <button
        type="button"
        className="b-btn b-btn-secondary shrink-0"
        // The usual colour is that of the line it is on.
        style={{ background: "var(--b-white)" }}
        onClick={() => void newFrom(file.id, { parentId: null })}
      >
        Use template
      </button>
    </div>
  );
}
