import {
  type FocusEvent,
  type FormEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { addressOf, fullAddress, readableAddress } from "./address";
import { hasNothingToShow, type Page } from "./page";
import { movePage } from "./pages";
import { giveKeyboard } from "./spots";
import { useBrowser } from "./store";

/** What the person typed. `isSent` once they pressed Return. */
interface Typed {
  text: string;
  isSent: boolean;
}

/** Where the page is, and the way to another one.

    It shows where the page is and not where it is going. While something new loads, only what
    the person typed themselves stands there. The old page is still on screen then, and it
    could otherwise look like a sign-in under the address of the real one.

    A fixed one can be read and copied: Preview always belongs to what runs. */
export function AddressField({
  page,
  isFixed = false,
  wrongId,
  onWrong,
}: {
  page: Page;
  isFixed?: boolean;
  /** The line that says what is wrong with it, when it is wrong. */
  wrongId?: string;
  onWrong: (isWrong: boolean) => void;
}) {
  const { id, loading, trouble } = page;
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useTyped(page);
  const [isIn, setIn] = useState(false);
  useCursorWhenAsked(id, field);

  // The name of the page that did not open is no danger: no page is on screen then.
  const address =
    trouble && hasNothingToShow(page) ? trouble.address : page.address;
  const shown = isIn ? fullAddress(address) : readableAddress(address);

  // All of it is marked, so that typing replaces it. Not before: the short address stood here
  // until now, and the mark goes when the text changes.
  useLayoutEffect(() => {
    if (isIn) field.current?.select();
  }, [isIn]);

  const go = (e: FormEvent) => {
    e.preventDefault();
    if (isFixed) return giveKeyboard(id);
    const text = typed?.text ?? shown;
    if (!text.trim()) return;
    const url = addressOf(text);
    onWrong(!url);
    if (!url) return;
    setTyped({ text: readableAddress(url), isSent: true });
    movePage(id, { to: { url } });
    giveKeyboard(id);
  };
  const leave = (e: FocusEvent) => {
    // Another program is in front for a moment, and the cursor is still in here.
    if (e.currentTarget === document.activeElement) return;
    setIn(false);
    // Half an address says nothing about the page beside it. On an empty page it stays.
    if (typed && !typed.isSent && address) {
      setTyped(null);
      onWrong(false);
    }
  };

  return (
    <form onSubmit={go} className="flex-1 basis-34 min-w-0">
      <input
        ref={field}
        type="text"
        inputMode="url"
        aria-label="Address"
        aria-busy={loading}
        aria-invalid={Boolean(wrongId)}
        aria-describedby={wrongId}
        placeholder={isFixed ? undefined : "Address"}
        title={isIn ? undefined : fullAddress(address)}
        readOnly={isFixed}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        value={typed?.text ?? shown}
        onChange={(e) => {
          setTyped({ text: e.target.value, isSent: false });
          onWrong(false);
        }}
        onFocus={() => setIn(true)}
        onBlur={leave}
        onMouseDown={markAll}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !typed) return;
          // Used up here: Escape also means other things in HQ.
          e.preventDefault();
          e.stopPropagation();
          setTyped(null);
          onWrong(false);
        }}
        className="b-input w-full h-8 px-2.5 truncate"
        style={isFixed ? { background: "var(--b-page)" } : undefined}
      />
    </form>
  );
}

/** The first press marks all of it, like in every browser. A press sets the cursor and would
    take the mark away again. */
function markAll(e: MouseEvent<HTMLInputElement>) {
  if (e.currentTarget === document.activeElement) return;
  e.preventDefault();
  e.currentTarget.focus();
}

/** What was typed stays while it is on its way, and only the app knows how long that is. It
    used to stay until the page had another address, had failed or had stopped loading. But a
    page can end the load of the person's and load itself again: then none of it happens, and
    it stood under the address of the other site for as long as it liked.

    What somebody is still typing is never taken away, whatever the page does meanwhile. */
function useTyped({ onItsWay }: Page) {
  const [typed, setTyped] = useState<Typed | null>(null);
  useEffect(() => {
    if (!onItsWay && typed?.isSent) setTyped(null);
  }, [onItsWay, typed]);
  return [typed, setTyped] as const;
}

/** An empty page starts here, and the key for the address leads here from a page. It is asked
    for once, so going through the tabs with the arrow keys does not end in this field. */
function useCursorWhenAsked(
  id: string,
  field: { current: HTMLInputElement | null },
) {
  const isAsked = useBrowser(({ wantsAddress }) => wantsAddress === id);
  useEffect(() => {
    if (!isAsked) return;
    useBrowser.setState({ wantsAddress: null });
    field.current?.focus();
    field.current?.select();
  }, [isAsked, field]);
}
