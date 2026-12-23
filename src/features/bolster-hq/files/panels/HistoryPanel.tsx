import { useRef, useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "../../components/FaIcon";
import { openFileActions, useOpenFile } from "../screen/useOpenFile";
import { canDo, type FileHistory, type HqFile } from "../types";
import { Activity } from "./history/Activity";
import { useFocusBack } from "./history/focusVersion";
import { useHistory } from "./history/useHistory";
import { restoreVersion } from "./history/versionActions";
import { VersionBar } from "./history/VersionBar";
import { VersionLine } from "./history/VersionLine";
import { versionDays } from "./history/versionList";
import { VersionTools } from "./history/VersionTools";
import { PanelHeader, PanelNote } from "./PanelHeader";
import { Tabs } from "./Tabs";

/** Every version of a file, and what else happened to it. Choosing a version shows
    it in place of the file, which stays as it is until someone restores one.

    A database has no versions, because people change it cell by cell. It shows each of
    those changes, which can be taken back one by one. */
export function HistoryPanel({ file }: { file: HqFile }) {
  // The panel stays open from file to file, also to one they may only look at.
  if (!canDo(file, "editor"))
    return (
      <>
        <PanelHeader title="History" />
        <PanelNote title="Only people who can edit see the history">
          An earlier version can hold what was taken out before this was shared.
        </PanelNote>
      </>
    );
  return <History key={file.id} file={file} />;
}

function History({ file }: { file: HqFile }) {
  const { history, problem } = useHistory(file.id);
  const version = useOpenFile((s) => s.version);
  const list = useRef<HTMLDivElement>(null);
  useFocusBack(version?.id ?? null, list);
  const hasVersions = file.kind !== "database";
  const [tab, setTab] = useState<"versions" | "activity">(
    hasVersions ? "versions" : "activity",
  );
  const [onlyNamed, setOnlyNamed] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const restore = () => {
    if (!version) return;
    setRestoring(true);
    restoreVersion(file, version)
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setRestoring(false));
  };

  return (
    <>
      <PanelHeader title="History" />
      {version && (
        <VersionBar
          version={
            history?.versions.find((v) => v.id === version.id) ?? version
          }
          isNow={version.id === history?.current}
          restoring={restoring}
          onRestore={file.trashed ? undefined : restore}
        />
      )}
      {/* On a phone the panel lies over the file, so the list makes room for the
          version that was chosen in it. "Back to now" brings it back. */}
      <div
        ref={list}
        className={`flex-1 min-h-0 flex flex-col ${version ? "max-md:hidden" : ""}`}
      >
        {hasVersions && (
          <Tabs
            label="History"
            tabs={[
              { id: "versions", name: "Versions" },
              { id: "activity", name: "Activity" },
            ]}
            value={tab}
            onChange={setTab}
          >
            {tab === "versions" && (
              <label className="flex items-center gap-1.5 pr-1 text-xs">
                <input
                  type="checkbox"
                  checked={onlyNamed}
                  onChange={(e) => setOnlyNamed(e.target.checked)}
                  style={{ accentColor: "var(--b-check)" }}
                />
                Only named
              </label>
            )}
          </Tabs>
        )}
        <div className="flex-1 min-h-0 overflow-y-auto b-scroll">
          {problem && !history && (
            <PanelNote title="The history could not be loaded">
              {problem}
            </PanelNote>
          )}
          {!history && !problem && (
            <p role="status" className="py-10 text-center">
              <FaIcon
                name="refresh"
                spin
                className="w-4 h-4"
                style={{ color: "var(--b-pitch-500)" }}
              />
              <span className="sr-only">Loading</span>
            </p>
          )}
          {history && tab === "activity" && (
            <Activity file={file} events={history.events} />
          )}
          {history && tab === "versions" && (
            <Versions
              file={file}
              history={history}
              selectedId={version?.id ?? null}
              onlyNamed={onlyNamed}
            />
          )}
        </div>
      </div>
    </>
  );
}

function Versions({
  file,
  history,
  selectedId,
  onlyNamed,
}: {
  file: HqFile;
  history: FileHistory;
  selectedId: string | null;
  onlyNamed: boolean;
}) {
  const days = versionDays(history.versions, { onlyNamed });
  if (days.length === 0)
    return onlyNamed ? (
      <PanelNote title="No version has a name yet">
        Choose a version and give it one, to find it again later.
      </PanelNote>
    ) : (
      <PanelNote title="Nothing in the history yet" />
    );
  return (
    <div data-versions className="px-2 pt-2 pb-6">
      {days.map(({ day, rows }) => (
        <section key={day} aria-label={day}>
          <h3 className="b-eyebrow px-2 pt-3 pb-1.5">{day}</h3>
          <ol>
            {rows.map((row) => (
              <VersionLine
                // The oldest stays the first of its run while more are added.
                key={row[row.length - 1].id}
                row={row}
                versions={history.versions}
                selectedId={selectedId}
                currentId={history.current}
                onSelect={openFileActions.showVersion}
              >
                {(version) => <VersionTools file={file} version={version} />}
              </VersionLine>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
