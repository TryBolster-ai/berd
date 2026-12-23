import { piecesOf } from "./oneGo.js";

/* Undo in a document where somebody else has typed since.

   Making a word bold cuts its line in three pieces, and undo puts the pieces together
   again: the letters go back into the first one, and the other two are taken away. When
   somebody else had typed in one of those, what they wrote was taken away with it. The same
   happened to words that were typed in a paragraph an agent had added.

   Now a piece stays when there is something of others in it, and with it the paragraph
   that it is in. Only the person's own change is taken back. */

/** @param frame the window that the editor runs in */
export function keepWhatOthersTyped(frame) {
  const { ParaRun } = frame.AscCommonWord;
  const history = frame.AscCommon.CollaborativeEditing.CoHistory;
  const work = history.GetReverseOwnChanges;

  history.GetReverseOwnChanges = () => {
    const step = history.OwnRanges.at(-1);
    const from = step && Math.min(...piecesOf(step).map((p) => p.Position));
    const changes = work.call(history);
    if (!step) return changes;
    // What the person did after it is taken back already, so this is from others.
    const theirs = new Set(
      history.Changes.slice(from)
        .filter((one) => one?.IsContentChange?.() && !one.IsReverted())
        .map((one) => one.GetClass())
        .filter((place) => place instanceof ParaRun),
    );
    return theirs.size > 0 ? withoutLoss({ changes, theirs }) : changes;
  };
}

/** @param changes what undo is about to do, in order, each with one thing that is added or
    taken away
    @param theirs the pieces of text that others wrote in */
export function withoutLoss({ changes, theirs }) {
  const isPlain = changes.every(
    (one) => !one.IsContentChange() || one.Items.length === 1,
  );
  if (!isPlain) return changes;

  /** How many letters are in a piece once everything here is done. */
  const lettersIn = (piece) =>
    changes.reduce(
      (count, one) =>
        one.IsContentChange() && one.GetClass() === piece
          ? count + (one.Add ? 1 : -1)
          : count,
      piece.Content.length,
    );
  const kept = new Set([...theirs].filter((piece) => lettersIn(piece) > 0));
  const keeps = (thing) =>
    kept.has(thing) ||
    (Array.isArray(thing?.Content)
      ? thing.Content.some(keeps)
      : Boolean(thing?.Content) && keeps(thing.Content));

  /** Where the things are that stay now, for each thing that they are in. */
  const places = new Map();
  return changes.filter((one) => {
    if (!one.IsContentChange()) return true;
    const stayed = places.get(one.GetClass()) ?? [];
    let at = one.UseArray ? one.PosArray[0] : one.Pos;
    // Everything behind them is one further than undo thinks.
    for (const place of stayed) if (at >= place) at++;
    if (!one.Add && keeps(one.Items[0])) {
      stayed.push(at);
      stayed.sort((a, b) => a - b);
      places.set(one.GetClass(), stayed);
      return false;
    }
    if (one.UseArray) one.PosArray[0] = at;
    else one.Pos = at;
    places.set(
      one.GetClass(),
      stayed.map((place) =>
        one.Add ? place + (at <= place) : place - (at < place),
      ),
    );
    return true;
  });
}
