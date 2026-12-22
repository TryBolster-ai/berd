import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { downloadBlob } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { errorMessage } from "../workflows/fields";
import { isPicture, type MessageFile, sizeLabel } from "./files";

/* Pictures already fetched, so scrolling back or opening one does not fetch it
   again. Kept until the page closes. */
const pictures = new Map<string, Promise<string>>();

function pictureUrl(id: string) {
  let url = pictures.get(id);
  if (!url) {
    url = downloadBlob(id, useBolsterHqStore.getState().controlPlaneUrl).then(
      (data) => URL.createObjectURL(data),
    );
    url.catch(() => pictures.delete(id));
    pictures.set(id, url);
  }
  return url;
}

/* Saved, never opened in the page: a web page someone attached would otherwise run
   with the reader's access to HQ. */
async function save(file: MessageFile) {
  try {
    const url = URL.createObjectURL(
      await downloadBlob(file.id, useBolsterHqStore.getState().controlPlaneUrl),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    toast.error(errorMessage(err));
  }
}

export function MessageFiles({ files }: { files: MessageFile[] }) {
  return (
    <ul className="mt-1.5 flex flex-wrap gap-2">
      {files.map((file) => (
        <li key={file.id} className="max-w-[min(360px,100%)]">
          {isPicture(file) ? <Picture file={file} /> : <FileCard file={file} />}
        </li>
      ))}
    </ul>
  );
}

function FileCard({ file }: { file: MessageFile }) {
  return (
    <button
      type="button"
      onClick={() => void save(file)}
      title={`Download ${file.name}`}
      className="b-file-card"
    >
      <span className="b-file-icon">
        <FaIcon name="file" className="w-4 h-4" />
      </span>
      <span className="min-w-0 text-left">
        <span className="block truncate text-sm font-medium">{file.name}</span>
        <span className="block text-xs" style={{ color: "var(--b-pitch-600)" }}>
          {sizeLabel(file.size)}
        </span>
      </span>
      <FaIcon name="download" className="w-3.5 h-3.5 ml-auto shrink-0" />
    </button>
  );
}

function Picture({ file }: { file: MessageFile }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let current = true;
    pictureUrl(file.id)
      .then((u) => current && setUrl(u))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [file.id]);

  if (failed) return <FileCard file={file} />;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!url}
        aria-label={`Open ${file.name}`}
        className="b-picture"
      >
        {url && <img src={url} alt={file.name} />}
      </button>
      {open && (
        <HqDialog
          wide
          title={file.name}
          onClose={() => setOpen(false)}
          footer={
            <button
              type="button"
              onClick={() => void save(file)}
              className="b-btn b-btn-secondary"
            >
              <FaIcon name="download" className="w-3.5 h-3.5" />
              Download
            </button>
          }
        >
          <img src={url} alt={file.name} className="mx-auto max-h-[70vh]" />
        </HqDialog>
      )}
    </>
  );
}
