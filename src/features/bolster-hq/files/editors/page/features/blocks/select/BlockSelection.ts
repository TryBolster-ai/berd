import { Fragment, type Node, Slice } from "@tiptap/pm/model";
import {
  Selection,
  type SelectionBookmark,
  SelectionRange,
  type Transaction,
} from "@tiptap/pm/state";
import type { Mappable } from "@tiptap/pm/transform";
import {
  nameUnit,
  removeUnits,
  replaceUnit,
  standalone,
} from "../model/changes";
import { caretIn, caretNear } from "../model/lines";
import {
  endOf,
  outermost,
  type Unit,
  unitAt,
  unitById,
  unitsBetween,
  withFollowers,
} from "../model/units";

/**
 * Whole blocks that are selected, which do not have to be next to each other.
 *
 * A selection like any other, so that copying, bold and everything else that works on
 * what is selected works on them too.
 */
export class BlockSelection extends Selection {
  /**
   * @param units in the order of the page and not inside each other
   * @param tail the block where selecting started
   * @param tip the block it went to, which the arrow keys move
   */
  constructor(
    readonly units: Unit[],
    doc: Node,
    readonly tail: number,
    readonly tip: number,
  ) {
    const ranges = units.map(
      (u) => new SelectionRange(doc.resolve(u.pos), doc.resolve(endOf(u))),
    );
    super(ranges[0].$from, ranges[ranges.length - 1].$to, ranges);
  }

  // The base class has the end of the first block here.
  get $to() {
    return this.ranges[this.ranges.length - 1].$to;
  }

  /** Null when none of these places is a block. */
  static of(
    doc: Node,
    positions: number[],
    tail = positions[0],
    tip = positions[positions.length - 1],
  ): BlockSelection | null {
    const units = outermost(
      positions.flatMap((pos) => {
        const unit = unitAt(doc, pos);
        return unit ? withFollowers(doc, unit) : [];
      }),
    );
    return units.length ? new BlockSelection(units, doc, tail, tip) : null;
  }
  /** Everything from one block to another. */
  static between(doc: Node, tail: number, tip: number) {
    const all = unitsBetween(doc, tail, tip).map((u) => u.pos);
    return BlockSelection.of(doc, all, tail, tip);
  }

  eq(other: Selection): boolean {
    return (
      other instanceof BlockSelection &&
      other.tip === this.tip &&
      other.units.length === this.units.length &&
      other.units.every((u, i) => u.pos === this.units[i].pos)
    );
  }

  map(doc: Node, mapping: Mappable): Selection {
    return this.getBookmark().map(mapping).resolve(doc);
  }

  content(): Slice {
    return new Slice(
      Fragment.from(standalone(this.$from.doc, this.units)),
      0,
      0,
    );
  }

  /** Deletes the blocks, or puts something else in their place. */
  replace(tr: Transaction, content = Slice.empty) {
    if (content.size === 0) {
      removeUnits(tr, this.units);
      // Not into a toggle, which may be closed.
      tr.setSelection(caretNear(tr.doc, this.$from.pos, () => false));
      return;
    }
    this.clear(tr);
    tr.replaceSelection(content);
  }
  replaceWith(tr: Transaction, node: Node) {
    this.clear(tr);
    tr.replaceSelectionWith(node, false);
  }
  /** Leaves one empty line where the blocks were, with the caret in it. */
  private clear(tr: Transaction) {
    const [first, ...rest] = this.units;
    const { paragraph } = tr.doc.type.schema.nodes;
    const blockId = nameUnit(tr, first);
    removeUnits(tr, rest);
    const left = unitById(tr.doc, blockId);
    if (!left) return;
    replaceUnit(tr, left, [paragraph.create({ blockId })]);
    const line = unitById(tr.doc, blockId);
    if (line) tr.setSelection(caretIn(tr.doc, line));
  }

  toJSON() {
    return {
      type: "blocks",
      at: this.units.map((u) => u.pos),
      tail: this.tail,
      tip: this.tip,
    };
  }
  static fromJSON(
    doc: Node,
    json: { at: number[]; tail: number; tip: number },
  ): Selection {
    return new Bookmark(json.at, json.tail, json.tip).resolve(doc);
  }
  getBookmark(): SelectionBookmark {
    return new Bookmark(
      this.units.map((u) => u.pos),
      this.tail,
      this.tip,
    );
  }
}
/* The browser shows no selection of its own. The blocks are lit up instead. */
BlockSelection.prototype.visible = false;
Selection.jsonID("blocks", BlockSelection);

class Bookmark implements SelectionBookmark {
  constructor(
    readonly at: number[],
    readonly tail: number,
    readonly tip: number,
  ) {}
  map(mapping: Mappable): SelectionBookmark {
    const at = this.at.flatMap((pos) => {
      const { pos: now, deletedAfter } = mapping.mapResult(pos, 1);
      return deletedAfter ? [] : [now];
    });
    return new Bookmark(
      at,
      mapping.map(this.tail, 1),
      mapping.map(this.tip, 1),
    );
  }
  resolve(doc: Node): Selection {
    const tip = Math.max(0, Math.min(this.tip, doc.content.size));
    return (
      BlockSelection.of(doc, this.at, this.tail, this.tip) ??
      Selection.near(doc.resolve(tip))
    );
  }
}
