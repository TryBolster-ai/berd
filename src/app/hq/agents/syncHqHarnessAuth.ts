import {
  getStoredAuthToken,
  resolveControlPlaneBaseUrl,
} from "@/features/bolster-hq/platform/bridge";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { useProviderModelCacheStore } from "@/features/providers/stores/providerModelCacheStore";
import { getClient } from "@/shared/api/acpConnection";

let lastSyncedKey = "";

/** Keeps the bundled `goosed` sidecar informed of the signed-in user's Bolster HQ server URL
    and session token (`isSecret: false` so macOS Keychain never prompts), allowing the
    built-in `Bolster HQ` coding harness (`bolster-hq`) to call company-wide AI models through
    the HQ server vault without any separate CLI install or personal AI account login. */
export async function syncHqHarnessAuth(options?: {
  refreshModels?: boolean;
}): Promise<void> {
  const configuredUrl = useBolsterHqStore.getState().controlPlaneUrl;
  const serverUrl = resolveControlPlaneBaseUrl(configuredUrl);
  const authToken = getStoredAuthToken();
  if (!serverUrl) return;

  const syncKey = `${serverUrl}::${authToken}`;
  const changed = syncKey !== lastSyncedKey;

  try {
    const client = await getClient();
    await Promise.all([
      client.goose.GooseUnstableConfigUpsert({
        key: "BOLSTER_HQ_SERVER_URL",
        value: serverUrl,
        isSecret: false,
      }),
      client.goose.GooseUnstableConfigUpsert({
        key: "BOLSTER_HQ_AUTH_TOKEN",
        value: authToken,
        isSecret: false,
      }),
    ]);
    lastSyncedKey = syncKey;
    if (options?.refreshModels ?? changed) {
      void useProviderModelCacheStore
        .getState()
        .refreshProviderModels("bolster-hq")
        .catch(() => {});
    }
  } catch {
    // Non-fatal while engine is still starting or running in unit tests without goosed.
  }
}
