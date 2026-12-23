import { type Editor, getRenderedAttributes } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import type { NodeView, ViewMutationRecord } from "@tiptap/pm/view";
import { widthsOf } from "../model/change";
import { hasHeaderColumn, hasHeaderRow } from "../model/grid";

/** A column without a width of its own is never narrower than this. */
export const NARROWEST = 96;
/** Someone who drags its edge can go further. */
export const NARROWEST_BY_HAND = 48;

/**
 * Draws a table in a box of its own that scrolls sideways, so that a wide table never
 * makes the page wide.
 *
 * Columns share the width of the page until someone drags one. From then on each has a
 * width of its own, so that the others stay where they are.
 */
export class TableView implements NodeView {
  dom = document.createElement("div");
  contentDOM = document.createElement("tbody");
  private table = document.createElement("table");
  private group = document.createElement("colgroup");
  /** The widths while someone drags. What others do must not take them back. */
  private dragged: (number | null)[] | null = null;

  constructor(
    private node: Node,
    private editor: Editor,
  ) {
    this.dom.className = "b-table";
    const scroller = document.createElement("div");
    scroller.className = "b-table-scroll b-scroll";
    this.table.append(this.group, this.contentDOM);
    scroller.append(this.table);
    this.dom.append(scroller);
    this.draw();
  }

  update(node: Node): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.draw();
    return true;
  }

  /** Shows other widths without saving them. Null goes back to those of the table. */
  tryWidths(widths: (number | null)[] | null) {
    this.dragged = widths;
    this.drawWidths();
  }

  /** ProseMirror only has to look at what is in the cells. */
  ignoreMutation(change: ViewMutationRecord): boolean {
    return (
      change.type !== "selection" && !this.contentDOM.contains(change.target)
    );
  }

  private draw() {
    const { dom, node } = this;
    const all = getRenderedAttributes(
      node,
      this.editor.extensionManager.attributes.filter(
        (a) => a.type === node.type.name,
      ),
    );
    for (const name of dom.getAttributeNames())
      if (name.startsWith("data-") && !(name in all)) dom.removeAttribute(name);
    for (const [name, value] of Object.entries(all))
      if (name.startsWith("data-") && dom.getAttribute(name) !== String(value))
        dom.setAttribute(name, String(value));
    const table = { node, pos: 0 };
    this.table.classList.toggle("has-header-row", hasHeaderRow(table));
    this.table.classList.toggle("has-header-column", hasHeaderColumn(table));
    this.drawWidths();
  }

  private drawWidths() {
    const own = widthsOf({ node: this.node, pos: 0 });
    const widths = this.dragged?.length === own.length ? this.dragged : own;
    while (this.group.childElementCount > widths.length)
      this.group.lastElementChild?.remove();
    while (this.group.childElementCount < widths.length)
      this.group.append(document.createElement("col"));
    widths.forEach((width, i) => {
      const col = this.group.children[i] as HTMLElement;
      const css = width ? `${width}px` : "";
      if (col.style.width !== css) col.style.width = css;
    });
    const total = widths.reduce<number>((sum, w) => sum + (w ?? NARROWEST), 0);
    const isFixed = widths.every((w) => w !== null);
    this.table.style.width = isFixed ? `${total}px` : "100%";
    this.table.style.minWidth = isFixed ? "" : `${total}px`;
  }
}

/** The view of the table with this element. */
const views = new WeakMap<Element, TableView>();
export const viewOf = (el: Element | null) => (el && views.get(el)) ?? null;
export const tableView = (node: Node, editor: Editor) => {
  const view = new TableView(node, editor);
  views.set(view.dom, view);
  return view;
};
