import { useState } from "react";
import { HqDialog } from "../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../workflows/fields";
import { webAddress } from "./webAddress";

/** Adds a website that is not in the marketplace. */
export function AddLinkDialog({
  start = "",
  onAdd,
  onClose,
}: {
  start?: string;
  onAdd: (app: { title: string; url: string }) => void;
  onClose: () => void;
}) {
  const [link, setLink] = useState(webAddress(start) ? start : "");
  const [name, setName] = useState(webAddress(start) ? "" : start);
  const [error, setError] = useState("");
  const add = () => {
    const url = webAddress(link);
    if (!url) return setError("Enter a web address, like app.example.com");
    onAdd({
      title: name.trim() || new URL(url).hostname.replace(/^www\./, ""),
      url,
    });
    onClose();
  };
  return (
    <HqDialog
      title="Add a website"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Cancel
          </button>
          <button type="button" onClick={add} className="b-btn b-btn-bolster">
            Add to sidebar
          </button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Labelled label="Link">
          <input
            type="text"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="app.example.com"
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled label="Name" optional>
          <input
            type="text"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <ErrorText>{error}</ErrorText>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </HqDialog>
  );
}
