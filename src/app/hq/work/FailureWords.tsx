import type { Failure } from "../failure";
import { FileList } from "./FileList";

/** What did not work and why. When it stopped for files that run commands by themselves,
    they stand below with their lines, because the person has to read them before they can
    say yes to them. */
export function FailureWords({
  failure: { title, detail, runs },
}: {
  failure: Failure;
}) {
  return (
    <>
      <div>
        <p className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
          {title}
        </p>
        <p className="text-sm whitespace-pre-wrap break-words">{detail}</p>
      </div>
      {runs && <FileList files={runs} />}
    </>
  );
}
