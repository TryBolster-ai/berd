import { toast } from "sonner";
import { fileApi } from "../../api";
import type { GivenRole, HqFile } from "../../types";
import { ROLE_WORDS } from "../share/words";
import type { InboxItem } from "./useInbox";
import { setAnswered } from "./useInbox";

/** Shows the answer at once and offers to undo it. */
function answer(
  noticeId: string,
  words: string,
  work: () => Promise<unknown>,
  undo: () => Promise<unknown>,
) {
  setAnswered(noticeId, true);
  const failed = (err: Error, answered: boolean) => {
    setAnswered(noticeId, answered);
    toast.error(err.message);
  };
  work().then(
    () =>
      toast(words, {
        action: {
          label: "Undo",
          onClick: () => {
            setAnswered(noticeId, false);
            undo().catch((err: Error) => failed(err, true));
          },
        },
      }),
    (err: Error) => failed(err, false),
  );
}

const setRole = (file: HqFile, personId: string, role: GivenRole | null) =>
  fileApi.share(file.id, { people: { [personId]: role } });

/** Lets them in. The server marks the request as answered. */
export const approve = (
  { notice, file }: InboxItem,
  role: GivenRole,
  name: string,
) =>
  answer(
    notice.id,
    `${name}: ${ROLE_WORDS[role].toLowerCase()}`,
    () => setRole(file, notice.fromId, role),
    async () => {
      await setRole(file, notice.fromId, null);
      await fileApi.answerRequest(notice.id, false);
    },
  );

/** They are not told, so that nobody has to say no to a colleague by machine. */
export const decline = ({ notice }: InboxItem, name: string) =>
  answer(
    notice.id,
    `Declined. ${name} is not told`,
    () => fileApi.answerRequest(notice.id, true),
    () => fileApi.answerRequest(notice.id, false),
  );
