import { useBolsterHqStore } from "../store/useBolsterHqStore";

/** The way to the marketplace from Settings, also for people who cannot change
    the sidebar and so have no "Add app" there. */
export function AppsLink() {
  const switchView = useBolsterHqStore((s) => s.switchView);
  return (
    <section className="b-card p-5 flex items-center justify-between gap-3">
      <div>
        <h2 className="b-h text-sm">Apps</h2>
        <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          Tools your team uses, one click away in the sidebar.
        </p>
      </div>
      <button
        type="button"
        onClick={() => switchView("apps")}
        className="b-btn b-btn-secondary"
      >
        Browse apps
      </button>
    </section>
  );
}
