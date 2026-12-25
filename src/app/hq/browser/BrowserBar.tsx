import { type ComponentProps, type ReactNode, useId, useState } from "react";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { cn } from "@/shared/lib/cn";
import { AddressField } from "./AddressField";
import { MoreMenu } from "./MoreMenu";
import { OPEN_OUTSIDE } from "./OpenOutside";
import { addressOutside, hasOneBefore, type Page } from "./page";
import { movePage, setWide, usePage } from "./pages";

/** The bar above a page.

    Tooltips are plain titles: pages lie on top of HQ, so one that HQ draws itself would be
    under the page.
    @param isAddressFixed the page belongs to what runs, so its address is only shown
    @param menu more items for ⋯, made of the parts of `shared/ui/dropdown-menu`
    @param children more buttons at the end. In a narrow panel they go into a second line */
export function BrowserBar(props: {
  id: string;
  isAddressFixed?: boolean;
  menu?: ReactNode;
  children?: ReactNode;
}): ReactNode {
  const page = usePage(props.id);
  return page && <Bar key={page.id} {...props} page={page} />;
}

function Bar({
  page,
  isAddressFixed,
  menu,
  children,
}: ComponentProps<typeof BrowserBar> & { page: Page }) {
  const [isWrong, setWrong] = useState(false);
  const wrongId = useId();
  const { id } = page;
  const { isWide, loading, canGoBack, canGoForward } = page;
  const outside = addressOutside(page);
  return (
    <div
      className="shrink-0 flex flex-wrap items-center gap-1 px-2 py-1.5"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <div className="flex">
        <BarButton
          icon="arrowLeft"
          label="Back"
          disabled={!canGoBack && !hasOneBefore(page)}
          onClick={() => movePage(id, "back")}
        />
        <BarButton
          icon="arrowRight"
          label="Forward"
          disabled={!canGoForward}
          onClick={() => movePage(id, "forward")}
        />
        <BarButton
          icon={loading ? "x" : "refresh"}
          label={loading ? "Stop loading" : "Reload"}
          disabled={!outside && !page.isAwake}
          onClick={() => movePage(id, loading ? "stop" : "reload")}
        />
      </div>
      <AddressField
        page={page}
        isFixed={isAddressFixed}
        wrongId={isWrong ? wrongId : undefined}
        onWrong={setWrong}
      />
      <div className="flex">
        <BarButton
          icon="zoomOut"
          label="Computer width"
          isOn={isWide}
          onClick={() => setWide(id, !isWide)}
        />
        <BarButton
          icon="external"
          label={OPEN_OUTSIDE}
          disabled={!outside}
          onClick={() => outside && void openExternalUrl(outside)}
        />
        <MoreMenu>{menu}</MoreMenu>
      </div>
      {children && (
        <div className="ml-auto flex items-center gap-1.5">{children}</div>
      )}
      {isWrong && (
        <div id={wrongId} className="basis-full px-1">
          <ErrorText>That is not an address</ErrorText>
        </div>
      )}
    </div>
  );
}

function BarButton({
  icon,
  label,
  isOn,
  disabled,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  /** For one that stays pressed. */
  isOn?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={isOn}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "b-icon-btn b-hover-btn disabled:opacity-35 disabled:pointer-events-none",
        isOn && "b-btn-selected",
      )}
      style={isOn ? undefined : { color: "var(--b-pitch-600)" }}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5" />
    </button>
  );
}
