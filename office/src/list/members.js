/* Who has the file open, as the list of changes tells it.

   Everybody works this out from the same entries in the same order, so all come to the
   same answer without asking each other.

   Someone who is the only one editing has the editor's full undo and redo. Then undoing
   something that was already sent takes it out of the list again: a cut. That must not
   happen any more once a second person builds on those changes. So a newcomer waits until
   the first one has said that there will be no more cuts, or says so itself when the
   first one does not answer, as when their computer sleeps. A cut that comes too late
   counts for nobody, and whoever made it loads the file again. */

export function createMembers() {
  const members = new Map();
  const editorsBut = (clientId) =>
    [...members.values()].filter((m) => m.canEdit && m.clientId !== clientId);

  return {
    get: (clientId) => members.get(clientId),
    all: () => [...members.values()],

    join({ clientId, userId, name, color, seq, body: { index, canEdit } }) {
      members.set(clientId, {
        clientId,
        userId,
        name,
        color,
        index,
        canEdit,
        joined: seq,
        mayCut: canEdit && editorsBut(clientId).length === 0,
      });
    },

    leave(clientId) {
      members.delete(clientId);
      const editors = editorsBut(null);
      if (editors.length === 1) editors[0].mayCut = true;
    },

    /** Someone who edited alone makes no more cuts.
        @param seen the newest entry they had when they said so */
    settle(clientId, seen) {
      const member = members.get(clientId);
      if (member && editorsBut(clientId).every((m) => m.joined <= seen))
        member.mayCut = false;
    },
    /** Someone starts to edit with what is in the list now. */
    begin(clientId) {
      for (const member of editorsBut(clientId)) member.mayCut = false;
    },

    /** Whether someone else could still take back what this tab would start from. */
    isWaitingFor: (clientId) => editorsBut(clientId).some((m) => m.mayCut),
  };
}
