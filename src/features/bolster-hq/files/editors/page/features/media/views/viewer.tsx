import { Component, type ReactNode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { EDITORS } from "@/features/bolster-hq/files/editors/registry";
import { useOpenFile } from "@/features/bolster-hq/files/screen/useOpenFile";
import type { HqFile } from "@/features/bolster-hq/files/types";
import type { OpenPage } from "../../types";

/** A file that breaks its viewer must not take the page with it. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="b-player-problem">This file cannot be shown here.</p>
    ) : (
      this.props.children
    );
  }
}

/**
 * A viewer tells the panels beside the file what it can do, as if it were the only one
 * on the screen. Here that is the page, so the page's own answer is put back.
 */
function keepPageInCharge(page: OpenPage): () => void {
  const { editor } = useOpenFile.getState();
  return useOpenFile.subscribe((now) => {
    if (now.fileId === page.id && now.editor !== editor)
      useOpenFile.setState({ editor });
  });
}

/** Shows a file with the same viewer that opens it, only to read. */
export function mountViewer(
  dom: HTMLElement,
  file: HqFile,
  page: OpenPage,
): () => void {
  const Viewer = file.kind === "folder" ? null : EDITORS[file.kind];
  if (!Viewer) return () => {};
  const stop = keepPageInCharge(page);
  const host = document.createElement("div");
  host.className = "b-file-viewer";
  dom.prepend(host);
  const root = createRoot(host);
  root.render(
    <Guard>
      <Suspense fallback={null}>
        <Viewer file={file} readOnly version={null} />
      </Suspense>
    </Guard>,
  );
  return () => {
    stop();
    // Not while the editor is still drawing, which React does not allow.
    setTimeout(() => root.unmount());
  };
}
