import { FaIcon } from "../../components/FaIcon";

/** While a file, or what opens it, is on its way. */
export function Loading() {
  return (
    <div className="h-full grid place-items-center" role="status">
      <FaIcon
        name="refresh"
        spin
        className="w-5 h-5"
        style={{ color: "var(--b-pitch-500)" }}
      />
      <span className="sr-only">Opening</span>
    </div>
  );
}
