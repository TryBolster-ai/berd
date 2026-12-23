import { tellProblem } from "@/features/bolster-hq/files/drive/tell";
import { canDo, type HqFile } from "@/features/bolster-hq/files/types";
import { fileActions } from "@/features/bolster-hq/files/useFiles";
import { NO_ACCESS, openHqFile, watchFile } from "../../inline/common/files";
import { fileIconEl, iconEl } from "../../inline/common/icons";
import { el, nodeView } from "../../inline/common/nodeView";
import type { OpenPage } from "../../types";
import "./web.css";

/** Brings a page back from the trash without leaving this one. */
function restoreButton(file: HqFile) {
  const button = el("button", "b-page-link-restore", "Restore");
  button.type = "button";
  button.addEventListener("click", (e) => {
    e.stopPropagation();
    fileActions.untrash(file.id).catch(tellProblem);
  });
  return button;
}

/** A page on a line of its own, with the name and icon it has now. */
export const pageLinkView = (page: OpenPage) =>
  nodeView(page, (tools) => {
    const dom = el("div", "b-page-link");
    dom.setAttribute("role", "link");
    if (page.readOnly) dom.tabIndex = 0;
    let watched = "";
    let unwatch = () => {};

    const show = (file: HqFile | undefined, known: boolean) => {
      dom.classList.toggle("is-gone", known && (!file || file.trashed));
      if (!file) {
        dom.replaceChildren(
          ...(known ? [iconEl("lock")] : []),
          el("span", "b-page-link-name", known ? NO_ACCESS : ""),
        );
        return;
      }
      const name = file.title || "Untitled";
      dom.setAttribute("aria-label", name);
      dom.replaceChildren(
        fileIconEl(file),
        el("span", "b-page-link-name", name),
        ...(file.trashed
          ? [el("span", "b-page-link-note", "In the trash")]
          : []),
        ...(file.trashed && !page.readOnly && canDo(file, "editor")
          ? [restoreButton(file)]
          : []),
      );
    };
    dom.addEventListener("click", (e) => {
      if (!e.shiftKey) openHqFile(String(tools.node().attrs.id), e);
    });
    dom.addEventListener("keydown", (e) => {
      if (e.key === "Enter") openHqFile(String(tools.node().attrs.id));
    });
    return {
      dom,
      draw({ attrs }) {
        const id = String(attrs.id ?? "");
        if (id === watched) return;
        watched = id;
        unwatch();
        unwatch = watchFile(id, show);
      },
      destroy: () => unwatch(),
    };
  });
