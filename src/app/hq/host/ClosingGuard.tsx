import { useEffect, useRef, useState } from "react";
import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import { BerdLook } from "../BerdLook";
import { isSending, useParcels } from "../sendWork";

/** Asks before the window closes while a change is on its way to GitHub. Closed in the
    middle, the branch may be there without a pull request, and the person would think it
    was sent. An update that wants to restart HQ waits as well.

    Quitting the whole app with the keyboard can not be held up from here. Nothing is lost
    by it: what was sent is not sent twice when they press Send again. */
export function ClosingGuard() {
  const sending = useParcels(isSending);
  const [asked, setAsked] = useState(false);
  const letGo = useRef(() => {});

  useEffect(() => {
    if (!sending) return;
    let over = false;
    let unlisten: (() => void) | undefined;
    const stay = (event: Event) => event.preventDefault();
    window.addEventListener("beforeunload", stay);
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) =>
        getCurrentWindow().onCloseRequested((event) => {
          event.preventDefault();
          setAsked(true);
        }),
      )
      .then((stop) => {
        if (over) stop();
        else unlisten = stop;
      })
      .catch((error) =>
        console.warn("HQ can not ask before it closes:", error),
      );
    letGo.current = () => {
      over = true;
      window.removeEventListener("beforeunload", stay);
      unlisten?.();
    };
    return () => {
      letGo.current();
      setAsked(false);
    };
  }, [sending]);

  if (!asked) return null;
  const close = async () => {
    letGo.current();
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  };
  return (
    <BerdLook>
      <HqDialog
        title="A change is being sent"
        onClose={() => setAsked(false)}
        footer={
          <>
            <Button kind="quiet" onClick={() => void close()}>
              Close anyway
            </Button>
            <Button kind="main" onClick={() => setAsked(false)}>
              Wait for it
            </Button>
          </>
        }
      >
        <p className="text-sm">
          If you close HQ now, it may not arrive. You can send it again later.
        </p>
      </HqDialog>
    </BerdLook>
  );
}
