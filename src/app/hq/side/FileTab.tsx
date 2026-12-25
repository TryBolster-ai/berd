import { useMemo } from "react";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { ArtifactPolicyProvider } from "@/features/chat/hooks/ArtifactPolicyContext";
import { useArtifactLinkHandler } from "@/features/chat/hooks/useArtifactLinkHandler";
import { ArtifactViewer } from "@/features/chat/ui/ArtifactViewer";
import type { Message } from "@/shared/types/messages";
import { FilePage } from "./file/FilePage";
import { pathIn } from "./file/pathIn";
import { fileKind } from "./fileKind";
import { Markable } from "./Markable";

/** A file of the change, in the way that suits it. It follows the file on the disk while the
    agent goes on writing.
    @param folder of the change */
export function FileTab({ path, folder }: { path: string; folder: string }) {
  const kind = fileKind(path);
  const name = pathIn(folder, path);
  if (kind === "html" || kind === "media")
    return <FilePage {...{ path, name, kind }} />;
  return (
    <Markable of={name}>
      <Document path={path} />
    </Markable>
  );
}

const NO_MESSAGES: Message[] = [];

/** Markdown and pictures, in the chat's own viewer. A path in a document counts from where the
    document lies and not from the project, as everybody who writes one means it. */
function Document({ path }: { path: string }) {
  return (
    <ArtifactPolicyProvider
      messages={NO_MESSAGES}
      sessionCwd={path.slice(0, path.lastIndexOf("/"))}
    >
      <Viewer path={path} />
    </ArtifactPolicyProvider>
  );
}

function Viewer({ path }: { path: string }) {
  const { handleContentClick, pathNotice } = useArtifactLinkHandler();
  const artifact = useMemo(
    () => ({
      resolvedPath: path,
      filename: path.slice(path.lastIndexOf("/") + 1),
      revision: 0,
    }),
    [path],
  );
  return (
    <>
      {pathNotice && (
        <div className="shrink-0 px-4 py-2">
          <ErrorText>{pathNotice}</ErrorText>
        </div>
      )}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: only for the links in it, which take keys themselves */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the same */}
      <div
        className="flex-1 min-h-0 flex flex-col"
        onClick={handleContentClick}
      >
        <ArtifactViewer artifact={artifact} inTab />
      </div>
    </>
  );
}
