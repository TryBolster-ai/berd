import { Component, type ErrorInfo, type ReactNode, Suspense } from "react";

/**
 * Around a part of HQ that is fetched when someone opens it.
 *
 * A tab that was open during a release asks for a file the server no longer has, and so
 * does one that was offline for a moment. That took all of HQ down, with the chats and
 * everything typed in them. Now only this part is missing. React does not fetch it again
 * by itself, so the way on is to reload, which also brings the new version.
 */
export class OpensLater extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[bolster-hq] A part did not open:", error, info);
  }
  render() {
    if (!this.state.failed)
      return <Suspense fallback={null}>{this.props.children}</Suspense>;
    return (
      <div
        role="alert"
        className="p-8 space-y-3 text-sm"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <p>
          This could not be opened. HQ may have a new version since you opened
          it, or the connection was gone for a moment.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="b-btn b-btn-secondary"
        >
          Reload HQ
        </button>
      </div>
    );
  }
}
