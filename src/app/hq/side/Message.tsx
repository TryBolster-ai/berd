import type { ComponentProps, ReactNode } from "react";
import { useKeyboardOf } from "../browser/keyboard";
import { Words } from "./Words";

/** Takes the place of what a tab would show: what is the matter, and the way on. Read out when
    it comes, at once when something went wrong. */
export function Message({
  isWrong = false,
  inPlaceOf,
  actions,
  ...words
}: ComponentProps<typeof Words> & {
  isWrong?: boolean;
  /** The page that was here until now. When it had the keyboard, these words get it. */
  inPlaceOf?: string;
  actions?: ReactNode;
}) {
  const place = useKeyboardOf(inPlaceOf);
  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll grid place-items-center p-6">
      <div className="max-w-sm space-y-4 text-center">
        <div
          ref={place}
          tabIndex={-1}
          role={isWrong ? "alert" : "status"}
          className="focus-override outline-none [box-shadow:none]"
        >
          <Words {...words} />
        </div>
        {actions && (
          <div className="flex flex-wrap justify-center gap-2">{actions}</div>
        )}
      </div>
    </div>
  );
}
