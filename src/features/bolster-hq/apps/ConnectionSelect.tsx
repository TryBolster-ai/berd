import { INPUT_CLASS, Labelled } from "../workflows/fields";
import { useApps, useConnections, works } from "./useApps";

/**
 * Which connection of an app to use, for every form that has to say it. One that its app
 * no longer takes can still be picked, because it may be repaired, but it says so. It used
 * to look like the others, and people found out when the first thing made with it failed.
 *
 * One that is chosen and not in the list stays in it, or the list would show another one
 * than the one that is used.
 */
export function ConnectionSelect({
  appId,
  label,
  value,
  onChange,
  mayBeNone = false,
}: {
  appId: string;
  label: string;
  value: string;
  onChange: (connectionId: string) => void;
  /** Whether it may be left open for now. */
  mayBeNone?: boolean;
}) {
  const connections = useConnections(appId);
  const loaded = useApps((s) => s.loaded);
  const listed = connections.some((c) => c.id === value);
  return (
    <Labelled label={label}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT_CLASS}
      >
        {mayBeNone && <option value="">Choose</option>}
        {value && !listed && (
          <option value={value}>
            {loaded ? "One that is gone" : "The one it uses now"}
          </option>
        )}
        {connections.map((c) => (
          <option key={c.id} value={c.id}>
            {works(c) ? c.name : `${c.name} (needs attention)`}
          </option>
        ))}
      </select>
    </Labelled>
  );
}
