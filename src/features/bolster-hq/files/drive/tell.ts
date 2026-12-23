import { type ExternalToast, toast } from "sonner";
import { errorMessage } from "../../workflows/fields";

/* Short messages about files. At the bottom, away from the search box and the New
   button, which people often go to next. */

const WHERE = { position: "bottom-center" } as const;

export const tell = (text: string, more: ExternalToast = {}) =>
  toast(text, { ...WHERE, ...more });

export const tellDone = (text: string) => {
  toast.success(text, WHERE);
};

export const tellProblem = (err: unknown) => {
  toast.error(errorMessage(err), WHERE);
};

export const tellWarning = (text: string) => {
  toast.warning(text, WHERE);
};

/** Shows that something takes a while, until `end` is called. */
export function tellBusy(text: string, onCancel: () => void) {
  const id = toast.loading(text, {
    ...WHERE,
    action: { label: "Cancel", onClick: onCancel },
  });
  return {
    say: (next: string) => {
      toast.loading(next, { id });
    },
    end: () => {
      toast.dismiss(id);
    },
  };
}
