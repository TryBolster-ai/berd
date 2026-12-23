import { useState } from "react";
import { HqDialog } from "../../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../../workflows/fields";
import { useAction } from "../parts";

/** Asks one thing and does something with the answer. It stays open when that fails, so
    nothing has to be typed twice. */
export function OneFieldDialog({
  title,
  label,
  help,
  start = "",
  button,
  long = false,
  onAnswer,
  onClose,
}: {
  title: string;
  label: string;
  help?: string;
  /** What is in the field already. */
  start?: string;
  button: string;
  /** For a few sentences instead of a name. */
  long?: boolean;
  onAnswer: (answer: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(start);
  const { busy, error, run } = useAction();
  const answer = value.trim();
  const send = async () => {
    if (answer && (await run(() => onAnswer(answer)))) onClose();
  };
  const field = {
    value,
    className: INPUT_CLASS,
    onChange: (e: { target: { value: string } }) => setValue(e.target.value),
  };
  return (
    <HqDialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            onClick={send}
            disabled={busy || !answer}
            className="b-btn b-btn-bolster"
          >
            {button}
          </button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Labelled label={label} help={help}>
          {long ? (
            <textarea rows={4} {...field} />
          ) : (
            <input maxLength={60} {...field} />
          )}
        </Labelled>
        <ErrorText>{error}</ErrorText>
      </form>
    </HqDialog>
  );
}
