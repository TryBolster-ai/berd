import {
  initProseMirrorDoc,
  updateYFragment,
  yXmlFragmentToProseMirrorRootNode,
} from "@tiptap/y-tiptap";
import { Fragment, Mark } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import { MARKDOWN_ATTRS, MARKDOWN_MARKS } from "../shared/page/extensions.mjs";
import { pageSchema } from "../shared/page/format.mjs";
import { pairUp } from "./pairUp.mjs";

/* Makes a page say something else with as few changes as possible.

   The Yjs editor binding can also turn one page into another, but it writes one
   changed piece for each text and pairs blocks by their place. Everything between two
   changes was then written again, which threw away what people were typing there. So
   the changes are worked out here, word by word, and handed over one at a time. */

/** The name the editor in the browser uses for the same thing. */
export const FRAGMENT = "default";

export const contentOf = (ydoc) =>
  yXmlFragmentToProseMirrorRootNode(
    ydoc.getXmlFragment(FRAGMENT),
    pageSchema,
  ).toJSON();

const isRemoved = (node) =>
  node.attrs.suggestion?.kind === "deletion" ||
  node.marks.some((m) => m.type.name === "deletion");

/** Remembers the answer for each node, as they never change. */
const remember = (fn) => {
  const seen = new WeakMap();
  return (node) => {
    if (!seen.has(node)) seen.set(node, fn(node));
    return seen.get(node);
  };
};
const wordsOf = (text) =>
  text.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];

/**
 * How two versions are compared.
 *
 * @param exact compares everything, as for bringing back an earlier version. Without
 *   it only what Markdown can say is compared, because an agent's text says nothing
 *   about colours, widths or ids, and those have to stay.
 */
function comparing(exact) {
  const attrs = (type, all) =>
    exact ? Object.keys(all) : (MARKDOWN_ATTRS[type] ?? []);
  const values = ({ type, attrs: all }) =>
    attrs(type.name, all).map((k) => all[k] ?? null);
  const markKeys = (marks) =>
    marks
      .filter((m) => exact || MARKDOWN_MARKS.includes(m.type.name))
      .map((m) => JSON.stringify([m.type.name, values(m)]));
  const skipped = exact ? () => false : isRemoved;

  /** The same for two nodes that say the same. */
  const key = remember((node) => {
    const inside = [];
    node.forEach((c) => {
      if (!skipped(c))
        inside.push(c.isText ? [c.text, markKeys(c.marks)] : key(c));
    });
    return JSON.stringify([node.type.name, values(node), inside]);
  });
  const wordCount = remember((node) => {
    const counts = new Map();
    let size = 0;
    for (const w of wordsOf(node.textBetween(0, node.content.size, " "))) {
      if (!w.trim()) continue;
      counts.set(w, (counts.get(w) ?? 0) + 1);
      size += 1;
    }
    return { counts, size };
  });

  /** From 0, which is another block, to 1, which is the same one. */
  const similar = (a, b) => {
    if (key(a) === key(b)) return 1;
    if (a.type !== b.type) return 0;
    if (exact && a.attrs.blockId && a.attrs.blockId === b.attrs.blockId)
      return 0.99;
    if (a.isAtom) return 0.5;
    const x = wordCount(a);
    const y = wordCount(b);
    let both = 0;
    for (const [w, n] of x.counts) both += Math.min(n, y.counts.get(w) ?? 0);
    const part = x.size + y.size ? (2 * both) / (x.size + y.size) : 0.5;
    if (part > 0.3) return part * 0.98;
    // A table with all new text is still that table, with its column widths.
    return a.isTextblock ? 0 : 0.1;
  };
  return { attrs, markKeys, skipped, key, similar };
}

/**
 * What has to change to get from one page to the other, with places in the first.
 *
 * `rounds[n]` holds the nth change of every text, `moves` the blocks that come or go.
 *
 * @param proposing leaves nothing to be changed in place that can be put beside what is
 *   there, because only that can be accepted or refused
 */
function changesBetween(before, after, how, proposing) {
  const rounds = [];
  const moves = [];
  const addToRound = (n, change) => {
    rounds[n] ??= [];
    rounds[n].push(change);
  };

  const pieces = (block) => {
    const out = [];
    block.forEach((c, offset) => {
      if (how.skipped(c)) return;
      if (!c.isText) {
        out.push({ text: how.key(c), node: c, from: offset, to: offset + 1 });
        return;
      }
      let at = offset;
      for (const text of wordsOf(c.text)) {
        out.push({ text, node: c, from: at, to: at + text.length });
        at += text.length;
      }
    });
    return out;
  };

  const inText = (a, b, start) => {
    const x = pieces(a);
    const y = pieces(b);
    let round = 0;
    const add = (change) => addToRound(round++, change);
    /** Words side by side that change in the same way change together. */
    let look = null;
    const addLook = (change) => {
      if (
        look?.to === change.from &&
        Mark.sameSet(look.off, change.off) &&
        Mark.sameSet(look.on, change.on)
      ) {
        look.to = change.to;
        return;
      }
      look = change;
      add(change);
    };
    const pairs = pairUp(
      x,
      y,
      (p) => p.text,
      (p, q) => (p.text === q.text ? 1 : 0),
    );
    let i = 0;
    let j = 0;
    for (const [m, n] of [...pairs, [x.length, y.length]]) {
      if (i < m || j < n) {
        const from = x[i] ? start + x[i].from : start + a.content.size;
        const nodes = y
          .slice(j, n)
          .map((piece) => newPiece(piece, keptMarks(x, i, m)));
        // Steps over words someone proposed to remove, which `x` does not have.
        const spans = [];
        for (const p of x.slice(i, m)) {
          const last = spans.at(-1);
          if (last?.to === start + p.from) last.to = start + p.to;
          else spans.push({ from: start + p.from, to: start + p.to });
        }
        if (spans.length === 0) spans.push({ from, to: from });
        spans.forEach((span, k) => {
          add({ ...span, nodes: k === 0 ? nodes : [] });
        });
      }
      if (m < x.length) {
        const was = how.markKeys(x[m].node.marks);
        const is = how.markKeys(y[n].node.marks);
        const off = x[m].node.marks.filter((k) =>
          how.markKeys([k]).some((s) => !is.includes(s)),
        );
        const on = y[n].node.marks.filter((k) =>
          how.markKeys([k]).some((s) => !was.includes(s)),
        );
        if (off.length || on.length)
          addLook({ from: start + x[m].from, to: start + x[m].to, off, on });
      }
      i = m + 1;
      j = n + 1;
    }
  };

  /* A replaced word in coloured text stays coloured, which the new text cannot say. */
  const keptMarks = (x, i, m) => {
    const unsaid = (piece) =>
      (piece?.node.marks ?? []).filter(
        (k) =>
          how.markKeys([k]).length === 0 &&
          !["insertion", "deletion"].includes(k.type.name),
      );
    if (m > i) return unsaid(x[i]);
    return unsaid(x[i - 1]).filter((k) => unsaid(x[i]).some((o) => o.eq(k)));
  };
  const newPiece = ({ node, text }, kept) => {
    const marks = kept.reduce((set, k) => k.addToSet(set), node.marks);
    return node.isText ? pageSchema.text(text, marks) : node.mark(marks);
  };

  const inBlocks = (a, b, start) => {
    const x = [];
    const at = [];
    a.forEach((c, offset, index) => {
      if (how.skipped(c)) return;
      x.push(c);
      at.push({
        from: start + offset,
        to: start + offset + c.nodeSize,
        index,
      });
    });
    const end = start + a.content.size;
    const y = [];
    b.forEach((c) => {
      if (!how.skipped(c)) y.push(c);
    });

    const pairs = [];
    let i = 0;
    let j = 0;
    for (const [m, n] of [
      ...(a.type.name === "columns"
        ? sideBySide(x, y)
        : pairUp(x, y, how.key, how.similar)),
      [x.length, y.length],
    ]) {
      // A cell or a toggle's title: there has to be exactly one, so it is changed and
      // not replaced, also when nothing in it is the same.
      const fixed =
        m > i &&
        m - i === n - j &&
        x.slice(i, m).every((c, k) => c.type === y[j + k].type) &&
        !a.canReplace(at[i].index, at[i].index, Fragment.from(y.slice(j, n)));
      if (fixed) while (i < m) pairs.push([i++, j++]);
      pairs.push([m, n]);
      i = m + 1;
      j = n + 1;
    }

    i = 0;
    j = 0;
    for (const [m, n] of pairs) {
      if (i < m || j < n) {
        const from = at[i]?.from ?? end;
        moves.push({
          from,
          to: m > i ? at[m - 1].to : from,
          nodes: y.slice(j, n),
        });
      }
      if (m < x.length && how.key(x[m]) !== how.key(y[n])) {
        const other = proposing && otherSettings(a, x[m], y[n], at[m].index);
        if (other) moves.push({ ...at[m], nodes: [other] });
        else inOne(x[m], y[n], at[m].from);
      }
      i = m + 1;
      j = n + 1;
    }
  };

  /* Columns have to be two to five at every step on the way. When some come and some
     go, they are paired by their place, so that only the last ones do. */
  const sideBySide = (x, y) => {
    const pairs = pairUp(x, y, how.key, how.similar);
    const most = Math.min(x.length, y.length);
    return pairs.length === most
      ? pairs
      : Array.from({ length: most }, (_, i) => [i, i]);
  };

  const newSettings = (was, is) =>
    how
      .attrs(was.type.name, was.attrs)
      .filter(
        (k) =>
          JSON.stringify(was.attrs[k] ?? null) !==
          JSON.stringify(is.attrs[k] ?? null),
      )
      .map((k) => [k, is.attrs[k]]);

  /** The block to propose when its settings change, such as the level of a heading, or
      null when they do not, or there cannot be two of it. */
  const otherSettings = (parent, was, is, index) => {
    const changed = newSettings(was, is);
    if (changed.length === 0) return null;
    // Colours and the like, of which the new text says nothing, stay.
    const attrs = { ...was.attrs, ...Object.fromEntries(changed) };
    const node = is.type.create(
      { ...attrs, blockId: is.attrs.blockId },
      is.content,
    );
    return parent.canReplace(index, index, Fragment.from(node)) ? node : null;
  };

  const inOne = (was, is, at) => {
    const attrs = newSettings(was, is);
    if (attrs.length) addToRound(0, { from: at, to: at, attrs });
    if (was.isTextblock) inText(was, is, at + 1);
    else if (!was.isAtom) inBlocks(was, is, at + 1);
  };

  inBlocks(before, after, 0);
  return { rounds, moves };
}

/** Proposes text or blocks to add and remove, for someone to accept. */
function propose(tr, { from, to, nodes }, by) {
  const removed = [];
  tr.doc.nodesBetween(from, to, (node, at) => {
    if (at < from || at + node.nodeSize > to || node.isText) return true;
    if (!isRemoved(node)) removed.push(at);
    return false;
  });
  const added = nodes.map((node) =>
    node.isText
      ? node.mark(pageSchema.marks.insertion.create(by).addToSet(node.marks))
      : node.type.create(
          { ...node.attrs, suggestion: { kind: "insertion", ...by } },
          node.content,
          node.marks,
        ),
  );
  if (added.length) tr.insert(to, Fragment.from(added));
  if (to > from && tr.doc.resolve(from).parent.isTextblock)
    tr.addMark(from, to, pageSchema.marks.deletion.create(by));
  for (const at of removed)
    tr.setNodeAttribute(at, "suggestion", { kind: "deletion", ...by });
}

/** The same words in bold, with a link or without one, to propose them. */
function inOtherLook(doc, from, to, { on, off }) {
  const words = [];
  doc.nodesBetween(from, to, (node, at) => {
    if (!node.isInline) return true;
    if (isRemoved(node)) return false;
    const piece = node.isText
      ? node.cut(Math.max(0, from - at), Math.min(node.nodeSize, to - at))
      : node;
    const left = off.reduce((set, m) => m.removeFromSet(set), piece.marks);
    words.push(piece.mark(on.reduce((set, m) => m.addToSet(set), left)));
    return false;
  });
  return words;
}

function carryOut(tr, change, suggest) {
  const from = tr.mapping.map(change.from, 1);
  const to = Math.max(from, tr.mapping.map(change.to, -1));
  if (change.attrs)
    for (const [k, v] of change.attrs) tr.setNodeAttribute(from, k, v);
  else if (change.on && suggest)
    propose(
      tr,
      { from, to, nodes: inOtherLook(tr.doc, from, to, change) },
      suggest,
    );
  else if (change.on) {
    for (const m of change.off) tr.removeMark(from, to, m);
    for (const m of change.on) tr.addMark(from, to, m);
  } else if (suggest) propose(tr, { ...change, from, to }, suggest);
  else tr.replaceWith(from, to, Fragment.from(change.nodes));
}

/**
 * Turns the page in `ydoc` into `json`.
 *
 * @param exact also takes over what Markdown cannot say, see comparing()
 * @param suggest `{ id, user }` to propose the changes instead of making them
 */
export function mergeInto(ydoc, json, { exact = false, suggest = null } = {}) {
  const fragment = ydoc.getXmlFragment(FRAGMENT);
  const { doc, meta } = initProseMirrorDoc(fragment, pageSchema);
  const { rounds, moves } = changesBetween(
    doc,
    pageSchema.nodeFromJSON(json),
    comparing(exact),
    suggest !== null,
  );
  const tr = new Transform(doc);
  const write = () => updateYFragment(ydoc, fragment, tr.doc, meta);
  ydoc.transact(() => {
    for (const round of rounds) {
      for (const change of round) carryOut(tr, change, suggest);
      write();
    }
    for (const move of moves) {
      carryOut(tr, move, suggest);
      write();
    }
  });
}
