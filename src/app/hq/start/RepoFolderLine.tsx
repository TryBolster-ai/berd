import { Muted } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { GitHubButton } from "@/features/bolster-hq/products/work/changeParts";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import type { RepoFolder } from "./useRepoFolder";

/** Which copy of the repo is used, in one line, because after the first time nobody needs
    to think about it. When they pick another one that is wrong, it says why below, and goes
    on with the one there was. While there is none, it asks for one and says what happens to
    it. */
export function RepoFolderLine({
  repo,
  place: { folder, looking, error, pick },
}: {
  repo: string;
  place: RepoFolder;
}) {
  if (looking) return <BusyLine>Looking for your copy of {repo}</BusyLine>;
  if (folder)
    return (
      <div className="space-y-1">
        <Muted className="flex flex-wrap items-center gap-x-2">
          <span className="break-all">
            In a folder of its own beside {folder}
          </span>
          <button
            type="button"
            onClick={() => void pick()}
            className="underline underline-offset-2"
          >
            Pick another copy
          </button>
        </Muted>
        <ErrorText>{error}</ErrorText>
      </div>
    );
  return (
    <div className="b-card p-4 space-y-3">
      <div>
        <p className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
          Where is your copy of {repo}?
        </p>
        <Muted className="block mt-0.5">
          The agent works in a folder that HQ makes beside it. What you have
          open in your copy stays as it is. If there is no copy on this computer
          yet, get one from GitHub first.
        </Muted>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button kind="main" icon="folderOpen" onClick={() => void pick()}>
          Pick the folder
        </Button>
        <GitHubButton url={`https://github.com/${repo}`} />
      </div>
    </div>
  );
}
