import type { Change } from "../types";

/** What becomes of a change of HQ itself. Merging it is only half of the way: it is
    tested again, HQ is released, and each person then takes the new version. Without these
    words people would merge, see no difference and think that it failed. What changes the
    desktop app itself is the exception, because that comes with a new installer. The
    server's own check named "release" says how far it is, and this promises nothing while
    that found a problem. */
export function HqRelease({ change: { status, checks } }: { change: Change }) {
  const byInstaller = checks.some((c) => c.id === "installer");
  if (status === "live")
    return (
      <p className="text-sm">
        It is released.{" "}
        {byInstaller
          ? "The desktop app gets it with a new installer."
          : "Whoever does not have it yet sees “Update available” at the top."}
      </p>
    );
  if (checks.some((c) => c.id === "release" && c.state === "problem"))
    return (
      <p className="text-sm">
        It is merged, but HQ was not released with it. Its checks say why.
      </p>
    );
  return (
    <p className="text-sm">
      {status === "merged" ? "It is merged. The" : "After it is merged, the"}{" "}
      tests run once more and HQ is released.{" "}
      {byInstaller
        ? "It changes the desktop app itself, so people get it with a new installer."
        : "Then “Update available” shows at the top for everyone in HQ."}
    </p>
  );
}
