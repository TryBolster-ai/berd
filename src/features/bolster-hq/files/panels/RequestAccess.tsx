import { useEffect, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileApi } from "../api";
import { fileOf } from "../useFiles";
import { askedAt, rememberAsking } from "./share/asked";
import { momentOf } from "./when";

/** For someone who followed a link to a file they cannot open. It is the same for a
    file that was never there, so a link gives nothing away, not even that there is
    a file. */
export function RequestAccess({ fileId }: { fileId: string }) {
  const me = useBolsterHqStore((s) => s.currentUserId);
  const openFile = useBolsterHqStore((s) => s.openFile);
  const [asked, setAsked] = useState(() => askedAt(me, fileId));
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // This screen goes when the file opens in its place.
  useEffect(
    () => () => {
      if (fileOf(fileId)) rememberAsking(me, fileId, null);
    },
    [me, fileId],
  );

  const ask = async () => {
    if (sending) return;
    setSending(true);
    setProblem(null);
    try {
      await fileApi.request(fileId, message.trim());
      const at = new Date().toISOString();
      rememberAsking(me, fileId, at);
      setAsked(at);
      setMessage("");
    } catch (err) {
      setProblem((err as Error).message);
    }
    setSending(false);
  };

  return (
    <div className="h-full overflow-y-auto b-scroll grid place-items-center p-4">
      <div className="b-card w-full max-w-md p-6 sm:p-8">
        <span
          className="w-10 h-10 grid place-items-center rounded-(--b-radius)"
          style={{ background: "var(--b-cement-200)", color: "var(--b-pitch)" }}
        >
          <FaIcon name={asked ? "check" : "lock"} className="w-4 h-4" />
        </span>
        <h1 className="b-h text-xl mt-4">
          {asked ? "Asked" : "You cannot open this file"}
        </h1>
        <p
          className="text-sm mt-1.5"
          role={asked ? "status" : undefined}
          style={{ color: "var(--b-pitch-600)" }}
        >
          {asked
            ? `Sent ${momentOf(asked)}. The file opens here as soon as its owner lets you in, and your Files inbox tells you.`
            : "It may be private, or no longer there. Ask, and its owner can let you in."}
        </p>
        <form
          className="mt-5 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          {!asked && (
            <textarea
              rows={3}
              maxLength={1_000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void ask();
              }}
              aria-label="Message to its owner"
              placeholder="Say what you need it for, if you like"
              className="b-input w-full px-3 py-2 resize-none"
            />
          )}
          {problem && (
            <p
              role="alert"
              className="text-sm"
              style={{ color: "var(--b-danger-ink)" }}
            >
              {problem}. Try again in a moment.
            </p>
          )}
          <div className="flex gap-2">
            {asked ? (
              <button
                type="button"
                className="b-btn b-btn-ghost order-1"
                onClick={() => setAsked(null)}
              >
                Ask again
              </button>
            ) : (
              <button
                type="submit"
                disabled={sending}
                className="b-btn b-btn-bolster"
              >
                Ask for access
              </button>
            )}
            <button
              type="button"
              className="b-btn b-btn-secondary"
              onClick={() => openFile(null)}
            >
              Back to Files
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
