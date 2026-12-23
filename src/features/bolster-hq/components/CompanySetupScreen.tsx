import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  fetchGoogleSsoConfigApi,
  type GoogleSsoConfig,
  getGoogleSsoStartUrl,
  isTauriRuntime,
  openExternalUrl,
  pollDesktopGoogleSsoApi,
  setStoredAuthToken,
  startDesktopGoogleSsoApi,
} from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { HUMAN_GLOOPIE_OPTIONS } from "./DollArtwork";

export function CompanySetupScreen() {
  const initializeRealCompanyWorkspace = useBolsterHqStore(
    (s) => s.initializeRealCompanyWorkspace,
  );
  const setAccountPassword = useBolsterHqStore((s) => s.setAccountPassword);
  const loginAsUser = useBolsterHqStore((s) => s.loginAsUser);
  const resetWorkspaceData = useBolsterHqStore((s) => s.resetWorkspaceData);
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  const dbStats = useBolsterHqStore((s) => s.dbStats);

  const hasExistingWorkspace = Boolean(dbStats && dbStats.tables.users > 0);
  const [signInEmail, setSignInEmail] = useState("");
  const [signInPassword, setSignInPassword] = useState("");

  const [ssoCfg, setSsoCfg] = useState<GoogleSsoConfig | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [founderName, setFounderName] = useState("");
  const [founderEmail, setFounderEmail] = useState("");
  const [founderRole, setFounderRole] = useState("Founder & CEO");
  const [password, setPassword] = useState("");
  const [avatarId, setAvatarId] = useState<string>(HUMAN_GLOOPIE_OPTIONS[0].id);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetchGoogleSsoConfigApi(controlPlaneUrl).then((cfg) => {
      if (cfg) setSsoCfg(cfg);
    });
  }, [controlPlaneUrl]);

  const handleGoogleSignIn = async () => {
    if (!ssoCfg?.configured) {
      toast.error(
        "Set GOOGLE_OAUTH_CLIENT_ID & GOOGLE_OAUTH_CLIENT_SECRET in .env (or Settings -> Members & roles) to enable Google SSO",
      );
      return;
    }
    if (isTauriRuntime()) {
      setBusy(true);
      try {
        const started = await startDesktopGoogleSsoApi(controlPlaneUrl);
        if (!started?.authUrl || !started?.pollId) {
          toast.error("Could not start Google SSO — check server connection");
          return;
        }
        await openExternalUrl(started.authUrl);
        toast.message("Finish signing in with Google in your browser…");
        for (let i = 0; i < 80; i += 1) {
          await new Promise((r) => setTimeout(r, 1500));
          const polled = await pollDesktopGoogleSsoApi(
            started.pollId,
            controlPlaneUrl,
          );
          if (polled?.status === "complete" && polled.token) {
            setStoredAuthToken(polled.token);
            useBolsterHqStore.setState({
              serverAuthenticated: true,
              needsCompanySetup: false,
            });
            await useBolsterHqStore.getState().hydrate();
            toast.success(
              `Signed in as ${polled.user?.name || polled.user?.email || "teammate"}`,
            );
            return;
          }
          if (polled?.status === "error" || polled?.status === "expired") {
            toast.error(polled.error || "Google sign-in expired");
            return;
          }
        }
        toast.error("Google sign-in timed out — please try again");
      } finally {
        setBusy(false);
      }
      return;
    }
    const url = getGoogleSsoStartUrl(controlPlaneUrl);
    if (!url) return;
    window.location.href = url;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim() || !founderName.trim()) {
      toast.error("Please enter both your company name and your name");
      return;
    }
    setBusy(true);
    try {
      await initializeRealCompanyWorkspace({
        companyName: companyName.trim(),
        founderName: founderName.trim(),
        founderEmail: founderEmail.trim(),
        founderRole: founderRole.trim() || "Owner",
        avatarId,
      });
      const createdUserId = useBolsterHqStore.getState().currentUserId;
      if (password.trim()) {
        await setAccountPassword(createdUserId, password.trim());
        await loginAsUser(createdUserId, password.trim());
      } else {
        await loginAsUser(createdUserId);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="relative bolster-hq-root bolster-dark h-screen w-screen overflow-y-auto flex items-center justify-center p-6 pt-14"
      style={{ background: "var(--b-page)", color: "var(--b-pitch)" }}
    >
      <div
        className="fixed inset-x-0 top-0 h-[52px] z-30 select-none"
        data-tauri-drag-region="deep"
      />
      <div
        className="w-full max-w-2xl b-card p-6 sm:p-8 space-y-6"
        style={{ boxShadow: "var(--b-shadow-md)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center font-bold text-sm"
              style={{ background: "var(--b-yellow)", color: "#1c1a1b" }}
            >
              B
            </span>
            <div>
              <h1 className="b-h text-lg leading-tight">
                Sign in or set up Bolster HQ
              </h1>
              <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
                Sign in with your @
                {(ssoCfg?.allowedDomains ?? ["bolsterbuilt.com"]).join(", @")}{" "}
                Google account, or create a clean local workspace below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="b-btn b-btn-bolster px-4 py-2 text-xs font-semibold"
          >
            Continue with Google (@
            {ssoCfg?.allowedDomains?.[0] ?? "bolsterbuilt.com"})
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          {hasExistingWorkspace && (
            <div
              className="p-4 rounded-xl space-y-3"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-pitch-200)",
              }}
            >
              <div className="b-h text-sm">
                Sign in with email &amp; password
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <input
                  type="text"
                  value={signInEmail}
                  onChange={(e) => setSignInEmail(e.target.value)}
                  placeholder="name@bolsterbuilt.com"
                  className="b-input px-3 py-2 text-xs"
                />
                <input
                  type="password"
                  value={signInPassword}
                  onChange={(e) => setSignInPassword(e.target.value)}
                  placeholder="Password"
                  className="b-input px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={busy || !signInEmail.trim()}
                  onClick={async () => {
                    setBusy(true);
                    const ok = await loginAsUser(
                      signInEmail.trim(),
                      signInPassword,
                    );
                    if (ok) {
                      useBolsterHqStore.setState({ needsCompanySetup: false });
                    }
                    setBusy(false);
                  }}
                  className="b-btn b-btn-primary px-4 py-2 text-xs font-semibold"
                >
                  Sign in
                </button>
              </div>
            </div>
          )}
          {!hasExistingWorkspace && (
            <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-6 items-start">
              {/* Live Animated 3D Gloopie Avatar Picker */}
              <div
                className="p-4 rounded-[0.4rem] flex flex-col items-center gap-3"
                style={{
                  background: "var(--b-cement-100)",
                  border: "1px solid var(--b-pitch-200)",
                }}
              >
                <video
                  key={avatarId}
                  src={`/assets/gloopies/${avatarId}.webm`}
                  poster={`/assets/gloopies/${avatarId}.png`}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="w-32 h-32 object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.45)]"
                />
                <div className="w-full space-y-1.5">
                  <div
                    className="text-[11px] font-medium text-center"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    Choose your 3D avatar
                  </div>
                  <div className="flex flex-wrap justify-center gap-1">
                    {HUMAN_GLOOPIE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAvatarId(opt.id)}
                        className={`px-2 py-0.5 rounded-lg text-[11px] font-medium transition ${
                          avatarId === opt.id
                            ? "b-btn-bolster"
                            : "b-btn-secondary"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Real Company & Founder Fields */}
              <div className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <span style={{ color: "var(--b-pitch-600)" }}>
                    Company name
                  </span>
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g., Bolster"
                    className="b-input w-full px-3 py-2 text-xs"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span style={{ color: "var(--b-pitch-600)" }}>
                      Your full name
                    </span>
                    <input
                      type="text"
                      required
                      value={founderName}
                      onChange={(e) => setFounderName(e.target.value)}
                      placeholder="e.g., Mike Bignold"
                      className="b-input w-full px-3 py-2 text-xs"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span style={{ color: "var(--b-pitch-600)" }}>
                      Role / title
                    </span>
                    <input
                      type="text"
                      value={founderRole}
                      onChange={(e) => setFounderRole(e.target.value)}
                      placeholder="Founder & CEO"
                      className="b-input w-full px-3 py-2 text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span style={{ color: "var(--b-pitch-600)" }}>
                      Work email
                    </span>
                    <input
                      type="email"
                      value={founderEmail}
                      onChange={(e) => setFounderEmail(e.target.value)}
                      placeholder="mike@bolsterbuilt.com"
                      className="b-input w-full px-3 py-2 text-xs"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span style={{ color: "var(--b-pitch-600)" }}>
                      Password (optional locally)
                    </span>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Set login password…"
                      className="b-input w-full px-3 py-2 text-xs"
                    />
                  </label>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resetWorkspaceData()}
                    className="b-btn b-btn-ghost text-xs"
                  >
                    Load sample demo workspace instead
                  </button>
                  <button
                    type="submit"
                    disabled={
                      busy || !companyName.trim() || !founderName.trim()
                    }
                    className="b-btn b-btn-bolster px-4 py-2 text-xs font-semibold"
                  >
                    {busy ? "Creating database…" : "Create company workspace"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
