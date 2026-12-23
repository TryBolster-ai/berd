import { EditorContent } from "@tiptap/react";
import { FaIcon } from "../../../components/FaIcon";
import { StartLine } from "../../templates/StartLine";
import { Notice } from "../../ui/Notice";
import type { EditorProps } from "../registry";
import { FEATURES } from "./features";
import { PageHeader } from "./header/PageHeader";
import { layoutOf } from "./header/PageOptions";
import { usePrinting } from "./print/usePrinting";
import { usePage } from "./usePage";
import { PageVersion } from "./version/PageVersion";
import "./page.css";

/** A page, which several people can write in at the same time. */
export default function PageEditor({ file, readOnly, version }: EditorProps) {
  return version ? (
    <PageVersion file={file} version={version} />
  ) : (
    <LivePage file={file} readOnly={readOnly} />
  );
}

function LivePage({ file, readOnly }: Omit<EditorProps, "version">) {
  const state = usePage(file, readOnly);
  usePrinting();
  if (state.is === "failed")
    return <Notice title="This page did not open" text={state.problem} />;
  if (state.is === "outdated")
    return (
      <Notice
        title="HQ was updated"
        text="This page has something new in it that this window does not know yet."
      >
        <button
          type="button"
          className="b-btn b-btn-bolster"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </Notice>
    );
  const editor = state.is === "open" ? state.editor : null;
  return (
    <div className="h-full overflow-y-auto b-scroll b-page-scroll">
      <div className="b-page-sheet" {...layoutOf(file)}>
        <PageHeader file={file} readOnly={readOnly} editor={editor} />
        {state.is === "open" ? (
          <div className="relative">
            <EditorContent editor={state.editor} />
            <StartLine file={file} editor={state.editor} page={state.page} />
            {FEATURES.map(({ Overlay }, i) =>
              Overlay ? (
                <Overlay
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes
                  key={i}
                  editor={state.editor}
                  page={state.page}
                />
              ) : null,
            )}
          </div>
        ) : (
          <FaIcon
            name="refresh"
            spin
            className="w-4 h-4 mt-4"
            style={{ color: "var(--b-pitch-500)" }}
          />
        )}
      </div>
    </div>
  );
}
