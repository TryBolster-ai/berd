import { useEffect, useState } from "react";
import { sizeText } from "../../kinds";
import { DownloadCard } from "../../screen/DownloadCard";
import { canDo } from "../../types";
import { EditorNotice } from "../EditorNotice";
import type { EditorProps } from "../registry";
import { useFileBytes } from "../useFileBytes";
import { useIsOpenFile } from "../useIsOpenFile";
import { addressFor } from "./address";
import { ImageView } from "./ImageView";
import { Player } from "./Player";
import { usePlayAddress } from "./usePlayAddress";

const asItIs = (blob: Blob) => blob;
const nothing = () => new Blob();

function useAddress(blob: Blob | null, mime: string) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return;
    let release: (() => void) | null = null;
    let isLatest = true;
    void addressFor(blob, mime).then((made) => {
      if (!isLatest) return made.release();
      release = made.release;
      setUrl(made.url);
    });
    return () => {
      isLatest = false;
      release?.();
    };
  }, [blob, mime]);
  return url;
}

/** Pictures, video and sound. */
export default function MediaViewer(props: EditorProps) {
  return props.file.kind === "image" ? (
    <Picture {...props} />
  ) : (
    <Playing {...props} />
  );
}

/** What someone may do with what is on screen. */
function useMay({ file, version }: EditorProps) {
  const isOpenFile = useIsOpenFile(file.id);
  return {
    isOpenFile,
    canComment: isOpenFile && !version && canDo(file, "commenter"),
  };
}

function Picture(props: EditorProps) {
  const { file, version } = props;
  const [blob, setBlob] = useState<Blob | null>(null);
  const { problem, retry } = useFileBytes({
    ...props,
    readOnly: true,
    open: asItIs,
    show: setBlob,
    read: nothing,
  });
  const url = useAddress(blob, file.mime);
  const may = useMay(props);
  /** The address of what the browser could not show. */
  const [failed, setFailed] = useState<string | null>(null);

  if (url === null)
    return (
      <EditorNotice
        problem={problem}
        loading={`Loading ${sizeText(version?.size ?? file.size)}`}
        onRetry={retry}
      />
    );
  // Broken, or made with something this browser does not know.
  if (failed === url) return <DownloadCard file={file} reason="broken" />;
  return (
    <ImageView
      // Another version starts from the beginning.
      key={url}
      file={file}
      url={url}
      {...may}
      onFailed={() => setFailed(url)}
    />
  );
}

/** The browser fetches a video or sound itself, piece by piece while it plays, so that
    a large one starts at once. */
function Playing(props: EditorProps) {
  const { file, version } = props;
  const { url, problem, cannotPlay, retry, failed } = usePlayAddress(
    file,
    version,
  );
  const may = useMay(props);
  if (url === null) return <EditorNotice problem={problem} onRetry={retry} />;
  if (cannotPlay) return <DownloadCard file={file} reason="broken" />;
  return (
    <Player
      // Another version starts from the beginning.
      key={version?.id ?? file.rev}
      file={file}
      url={url}
      {...may}
      onFailed={failed}
    />
  );
}
