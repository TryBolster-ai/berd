import { HqDialog } from "../../components/HqDialog";
import { resolveControlPlaneBaseUrl } from "../../platform/bridge";
import { Btn } from "../../ui";
import { CopyLine, Help, STRONG } from "../parts";
import type { MarketingHub } from "../types";
import { serverUrl } from "../useMarketing";

/** How to keep ads right from the page that shows them. The extension is in the code of HQ
    and not in Chrome's store, so somebody who has that code installs it. */
export function ExtensionDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const token = hub.commissionConfig.extensionToken;
  return (
    <HqDialog
      title="Chrome extension"
      onClose={onClose}
      footer={<Btn onClick={onClose}>Done</Btn>}
    >
      <ol className="space-y-4 text-sm" style={STRONG}>
        <li className="space-y-1.5">
          <p>
            1. In Chrome open chrome://extensions, turn on Developer mode,
            choose Load unpacked, and pick this folder in the code of HQ.
          </p>
          <CopyLine text="extensions/bolster-ad-saver" label="the folder" />
        </li>
        <li className="space-y-1.5">
          <p>2. Put in the address of HQ.</p>
          <CopyLine
            text={
              resolveControlPlaneBaseUrl(serverUrl()) || window.location.origin
            }
            label="the address"
          />
        </li>
        <li className="space-y-1.5">
          <p>3. Put in the token of this hub.</p>
          {token && <CopyLine text={token} label="the token" />}
          <Help>
            Whoever has it can add ads here, and nothing else. It cannot read
            anything.
          </Help>
        </li>
      </ol>
    </HqDialog>
  );
}
