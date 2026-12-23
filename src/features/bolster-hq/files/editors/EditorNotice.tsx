import { FaIcon } from "../../components/FaIcon";

/** While a file is on its way, or when it did not come. */
export function EditorNotice({
  problem,
  loading = "Opening",
  onRetry,
}: {
  problem: string | null;
  loading?: string;
  onRetry: () => void;
}) {
  if (problem === null)
    return (
      <div
        role="status"
        className="h-full flex flex-col items-center justify-center gap-3 text-sm"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="refresh" spin className="w-5 h-5" />
        {loading}
      </div>
    );
  return (
    <div
      role="alert"
      className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center text-sm"
    >
      <p className="b-h text-lg">This file could not be opened</p>
      <p style={{ color: "var(--b-pitch-600)" }}>{problem}</p>
      <button type="button" className="b-btn b-btn-secondary" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
