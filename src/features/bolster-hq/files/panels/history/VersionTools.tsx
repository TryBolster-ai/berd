import { useRef, useState } from "react";
import { toast } from "sonner";
import { FaIcon, type FaIconName } from "../../../components/FaIcon";
import type { FileVersion, HqFile } from "../../types";
import { focusVersion } from "./focusVersion";
import { nameVersion } from "./useHistory";
import { copyVersion, downloadVersion } from "./versionActions";

/** What can be done with the version that is open: name it, copy it, save it. */
export function VersionTools({
  file,
  version,
}: {
  file: HqFile;
  version: FileVersion;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [naming, setNaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = (work: Promise<unknown>) => {
    setBusy(true);
    work
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setBusy(false));
  };
  const name = (words: string | null, withKey: boolean) => {
    const list = root.current?.closest("[data-versions]");
    setNaming(false);
    if (words !== null && words !== (version.name ?? ""))
      run(nameVersion(file.id, version, words));
    // Not when they pressed something else, which has the focus by now.
    if (withKey) focusVersion(list, version.id);
  };
  if (naming)
    return (
      <div ref={root}>
        <NameField name={version.name ?? ""} onDone={name} />
      </div>
    );
  return (
    <div className="flex flex-wrap gap-1 pl-10 pt-1 pb-2">
      {!file.trashed && (
        <Tool icon="pencil" onClick={() => setNaming(true)}>
          {version.name ? "Rename" : "Name this version"}
        </Tool>
      )}
      <Tool
        icon="copy"
        disabled={busy}
        onClick={() => run(copyVersion(file, version))}
      >
        Make a copy
      </Tool>
      {file.kind !== "page" && (
        <Tool
          icon="download"
          disabled={busy}
          onClick={() => run(downloadVersion(file, version))}
        >
          Download
        </Tool>
      )}
    </div>
  );
}

function Tool({
  icon,
  children,
  ...props
}: {
  icon: FaIconName;
  children: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="b-btn b-btn-ghost px-2" {...props}>
      <FaIcon name={icon} className="w-3 h-3" />
      {children}
    </button>
  );
}

/** Enter or going elsewhere keeps the name, Escape leaves it as it was. An empty
    one takes the name off. */
function NameField({
  name,
  onDone,
}: {
  name: string;
  onDone: (name: string | null, withKey: boolean) => void;
}) {
  const [value, setValue] = useState(name);
  return (
    <form
      className="pl-11 pr-2 pt-1 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(value.trim(), true);
      }}
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: it takes the place of the button that was pressed
        autoFocus
        value={value}
        maxLength={120}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => onDone(value.trim(), false)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onDone(null, true);
        }}
        placeholder="Sent to the client"
        aria-label="Name of this version"
        className="b-input w-full px-2.5 py-1.5"
      />
    </form>
  );
}
