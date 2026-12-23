import { FaIcon } from "../../components/FaIcon";

/** Says where files from the computer will go. The list stays in sight, because
    they can go into one of its folders too. */
export function DropHint({ to }: { to: string }) {
  return (
    <div
      className="absolute inset-2 z-40 pointer-events-none flex items-end justify-center pb-8 rounded-(--b-radius-card)"
      style={{ border: "2px dashed var(--b-focus)" }}
    >
      <span
        className="b-card flex items-center gap-2.5 px-4 py-2.5 max-w-[80%] text-sm font-medium"
        style={{ boxShadow: "var(--b-shadow-md)" }}
      >
        <FaIcon name="upload" className="w-4 h-4 shrink-0" />
        <span className="truncate">Drop to add to {to}</span>
      </span>
    </div>
  );
}
