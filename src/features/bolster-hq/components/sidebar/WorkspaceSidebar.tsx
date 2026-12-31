import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AppLogo } from "../../apps/AppLogo";
import { openAppsLauncher } from "../../apps/useApps";
import { webAddress } from "../../apps/webAddress";
import {
  hostLabelOf,
  isAwayFromSaved,
  openWorkspaceTab,
  useWorkspaceBrowser,
} from "../../browser/useWorkspaceBrowser";
import { useHeldMenu } from "../../files/drive/touch";
import { afterMenu, type MenuEntry, RightClickMenu } from "../../files/ui/Menu";
import { useMay } from "../../lib/permissions";
import {
  ABOVE_STUFF,
  arrangeSidebar,
  modItemId,
  placesAfterMove,
  stuffItem,
} from "../../lib/sidebarLayout";
import { useModPages } from "../../mods/ModHost";
import { ModSlot } from "../../mods/ModSlot";
import { isTauriRuntime, openExternalUrl } from "../../platform/bridge";
import { SidebarProducts } from "../../products/SidebarProducts";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { useGovernanceStore } from "../../store/useGovernanceStore";
import { StuffSection } from "../../stuff/StuffSection";
import type { SidebarItem } from "../../types";
import { INPUT_CLASS, Labelled } from "../../workflows/fields";
import { MiniAgentAvatar } from "../DollArtwork";
import { FaIcon } from "../FaIcon";
import { HqDialog } from "../HqDialog";
import { InvitePeopleDialog } from "../InvitePeopleDialog";
import { DirectMessages } from "./DirectMessages";
import { NavCount, NavRow } from "./NavRow";
import { SidebarChannels } from "./SidebarChannels";
import { SidebarFavourites, SidebarFiles } from "./SidebarFiles";

/** The sidebar as the company has arranged it, hidden items included,
    with private browser link tabs filtered to their owner. */
export function useSidebarItems() {
  const stored = useBolsterHqStore((s) => s.sidebarItems);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const pages = useModPages().filter(({ page }) => !page.replaces);
  return arrangeSidebar(
    stored.filter(
      (i) =>
        i.kind !== "link" ||
        !i.private ||
        !i.ownerId ||
        i.ownerId === currentUserId ||
        (i.memberIds ?? []).includes(currentUserId),
    ),
    pages.map(({ key, page }) => ({ key, title: page.title })),
  );
}

/** "Stuff", which is on for the whole company when it is not hidden. */
export function useStuffItem() {
  const stored = useBolsterHqStore((s) => s.sidebarItems);
  return useMemo(() => stuffItem(stored), [stored]);
}

/* Everything between the top bar and Settings. The order, names and added apps
   are the same for the whole company, arranged directly via right-click menus and
   dragging instead of a separate sidebar editor mode. */
export function WorkspaceSidebar() {
  const mayEdit = useMay("sidebar");
  const mayAdmin = useMay("admin");
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const items = useSidebarItems();
  const view = useBolsterHqStore((s) => s.view);
  const changeSidebar = useBolsterHqStore((s) => s.changeSidebar);
  const removeSidebarItem = useBolsterHqStore((s) => s.removeSidebarItem);
  const stuff = useStuffItem();
  const [menuItemId, setMenuItemId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<SidebarItem | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [inviting, setInviting] = useState<SidebarItem | null>(null);
  const held = useHeldMenu();

  const isAbove = (i: SidebarItem) =>
    stuff.hidden || ABOVE_STUFF.includes(i.id);
  const visibleTop = items.filter((i) => !i.hidden && isAbove(i));
  const shown = groups(visibleTop);
  // Below the first single items, where mods have always added to the top.
  const top = shown[0] && !isSection(shown[0][0]) ? 1 : 0;

  const moveTopItem = (id: string, by: 1 | -1) => {
    const idx = visibleTop.findIndex((i) => i.id === id);
    const target = visibleTop[idx + by];
    if (idx < 0 || !target) return;
    const at = items.findIndex((i) => i.id === target.id);
    const places = new Map(
      placesAfterMove(items, id, at).map((p) => [p.id, p.position]),
    );
    changeSidebar(
      items
        .filter((i) => places.has(i.id))
        .map((item) => ({ item, patch: { position: places.get(item.id) } })),
    );
  };

  const contextEntriesFor = (item: SidebarItem | undefined): MenuEntry[] => {
    const isOwnLink =
      item?.kind === "link" &&
      Boolean(item.ownerId) &&
      item.ownerId === currentUserId;
    if (!mayEdit && !isOwnLink) return [];
    if (!item) {
      return [
        {
          label: "Add tab / app",
          icon: "plus",
          onSelect: () => openAppsLauncher(),
        },
      ];
    }
    const idx = visibleTop.findIndex((i) => i.id === item.id);
    const entries: MenuEntry[] = [];
    if (item.kind === "link" && item.url) {
      const url = webAddress(item.url);
      if (url) {
        const nav = useWorkspaceBrowser.getState().tabNav[item.id];
        const away = Boolean(nav && isAwayFromSaved(url, nav.url));
        const liveUrl = away && nav ? nav.url : url;
        if (away && nav) {
          entries.push({
            label: `Return to ${hostLabelOf(url)}`,
            icon: "undo",
            onSelect: () =>
              useWorkspaceBrowser.getState().returnTabToSaved({
                id: item.id,
                title: item.title,
                url,
                appId: item.appId,
                sidebarItemId: item.id,
              }),
          });
          entries.push({
            label: "Update saved tab location",
            icon: "pin",
            onSelect: () => {
              changeSidebar([{ item, patch: { url: nav.url } }]);
              toast.message(
                `Updated saved location to ${hostLabelOf(nav.url)}`,
              );
            },
          });
          entries.push("line");
        }
        entries.push({
          label: "Open in split view",
          icon: "panelRight",
          onSelect: () =>
            openWorkspaceTab(
              {
                id: item.id,
                title: item.title,
                url: liveUrl,
                appId: item.appId,
                sidebarItemId: item.id,
              },
              "split",
            ),
        });
        entries.push({
          label: "Open in external browser",
          icon: "external",
          onSelect: () => void openExternalUrl(liveUrl),
        });
      }
      const mayTogglePrivacy =
        mayAdmin || isOwnLink || (!item.ownerId && mayEdit);
      if (mayTogglePrivacy) {
        entries.push({
          label: item.private
            ? "Make public (company-wide)"
            : "Make private (only me)",
          icon: item.private ? "globe" : "lock",
          onSelect: () => {
            const nextPrivate = !item.private;
            changeSidebar([
              {
                item,
                patch: {
                  private: nextPrivate,
                  ownerId: item.ownerId || currentUserId || undefined,
                },
              },
            ]);
            toast.message(
              nextPrivate
                ? `${item.title} is now private to you`
                : `${item.title} is now public for everyone`,
            );
          },
        });
        if (item.private) {
          entries.push({
            label: "Invite people…",
            icon: "userPlus",
            onSelect: afterMenu(() => setInviting(item)),
          });
        }
      }
      if (mayAdmin && item.appId && item.appId !== "github") {
        const isCompanyAuth = item.authScope !== "user";
        entries.push({
          label: isCompanyAuth
            ? "Switch to individual sign-in"
            : "Switch to company-wide (Vault)",
          icon: isCompanyAuth ? "user" : "shield",
          onSelect: () => {
            const nextScope = isCompanyAuth ? "user" : "company";
            changeSidebar([{ item, patch: { authScope: nextScope } }]);
            toast.message(
              nextScope === "company"
                ? `${item.title} now uses company-wide Vault credentials`
                : `${item.title} now requires individual sign-in`,
            );
          },
        });
      }
      entries.push({
        label: "Rename",
        icon: "pencil",
        onSelect: afterMenu(() => {
          setRenameDraft(item.title);
          setRenaming(item);
        }),
      });
    }
    if (mayEdit && idx > 0) {
      entries.push({
        label: "Move up",
        icon: "arrowUp",
        onSelect: () => moveTopItem(item.id, -1),
      });
    }
    if (mayEdit && idx >= 0 && idx < visibleTop.length - 1) {
      entries.push({
        label: "Move down",
        icon: "arrowDown",
        onSelect: () => moveTopItem(item.id, 1),
      });
    }
    entries.push({
      label: "Add tab / app",
      icon: "plus",
      onSelect: () => openAppsLauncher(),
    });
    if (item.kind === "link") {
      entries.push("line", {
        label: "Unpin from sidebar",
        icon: "pin",
        danger: true,
        onSelect: () => removeSidebarItem(item.id),
      });
    }
    return entries;
  };

  const aimTopMenu = (e: React.MouseEvent) => {
    const el = (e.target as Element).closest<HTMLElement>(
      "[data-sidebar-item]",
    );
    const id = el?.dataset.sidebarItem ?? null;
    const hit = id ? visibleTop.find((i) => i.id === id) : undefined;
    const isOwn =
      hit?.kind === "link" &&
      Boolean(hit.ownerId) &&
      hit.ownerId === currentUserId;
    if (!mayEdit && !isOwn) {
      e.preventDefault();
      return;
    }
    setMenuItemId(id);
  };

  const draw = (group: SidebarItem[]) => (
    <div key={group[0].id} className="space-y-0.5">
      {group.map((item) => (
        <div key={item.id} data-sidebar-item={item.id}>
          <Item item={item} />
        </div>
      ))}
    </div>
  );

  const chosenItem = menuItemId
    ? visibleTop.find((i) => i.id === menuItemId)
    : undefined;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-2.5 space-y-4">
      <ChiefOfStaffFrontDoor />
      <RightClickMenu
        entries={contextEntriesFor(chosenItem)}
        onOpen={held.onOpen}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: right-click context menu for top sidebar items */}
        <div
          {...held.handlers}
          onPointerDown={(e) => {
            if (e.pointerType === "touch") aimTopMenu(e);
          }}
          onContextMenu={aimTopMenu}
          className="space-y-4"
        >
          {shown.slice(0, top).map(draw)}
          <ModSlot name="sidebar.top" />
          {shown.slice(top).map(draw)}
        </div>
      </RightClickMenu>
      {!stuff.hidden && (
        <>
          <StuffSection
            title={stuff.title}
            items={items.filter((i) => !isAbove(i))}
          />
          {/* What mods add to the sections that are in Stuff now. */}
          <ModSlot name="sidebar.products" />
          <ModSlot name="sidebar.channels" />
          <ModSlot name="sidebar.files" />
          <SidebarFavourites />
        </>
      )}
      <div className="flex items-center gap-1" data-mod-safe>
        <NavRow
          quiet
          icon={<FaIcon name="plus" className="w-4 h-4 shrink-0" />}
          label="Add tab / app"
          active={view === "apps"}
          onClick={openAppsLauncher}
        />
      </div>
      <ModSlot name="sidebar.directMessages">
        <DirectMessages />
      </ModSlot>
      <ModSlot name="sidebar.bottom" />

      {renaming && (
        <HqDialog
          title="Rename pinned app"
          onClose={() => setRenaming(null)}
          footer={
            <>
              <button
                type="button"
                className="b-btn b-btn-ghost"
                onClick={() => setRenaming(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!renameDraft.trim()}
                className="b-btn b-btn-bolster"
                onClick={() => {
                  const next = renameDraft.trim();
                  if (next && next !== renaming.title) {
                    changeSidebar([{ item: renaming, patch: { title: next } }]);
                  }
                  setRenaming(null);
                }}
              >
                Save
              </button>
            </>
          }
        >
          <Labelled label="Name">
            <input
              value={renameDraft}
              maxLength={60}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && renameDraft.trim()) {
                  const next = renameDraft.trim();
                  if (next !== renaming.title) {
                    changeSidebar([{ item: renaming, patch: { title: next } }]);
                  }
                  setRenaming(null);
                }
              }}
              className={INPUT_CLASS}
            />
          </Labelled>
        </HqDialog>
      )}

      {inviting && (
        <InvitePeopleDialog
          title={inviting.title}
          ownerId={inviting.ownerId}
          initialMemberIds={inviting.memberIds ?? []}
          onClose={() => setInviting(null)}
          onSave={(memberIds) => {
            changeSidebar([{ item: inviting, patch: { memberIds } }]);
            toast.message(
              memberIds.length > 0
                ? `Updated access for ${inviting.title}`
                : `${inviting.title} is private to you only`,
            );
          }}
        />
      )}
    </div>
  );
}

const isSection = ({ id }: SidebarItem) =>
  id === "products" || id === "channels" || id === "files";

/** Single items next to each other stay together, and sections stand apart. */
function groups(items: SidebarItem[]): SidebarItem[][] {
  const out: SidebarItem[][] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (last && !isSection(item) && !isSection(last[0])) last.push(item);
    else out.push([item]);
  }
  return out;
}

function Item({ item }: { item: SidebarItem }) {
  if (item.kind === "link") return <AppRow item={item} />;
  if (item.kind === "mod") return <ModPageRow item={item} />;
  switch (item.id) {
    case "canvas":
      return <CanvasRow title={item.title} />;
    case "myday":
      return <MyDayRow title={item.title} />;
    case "products":
      return (
        <ModSlot name="sidebar.products">
          <SidebarProducts title={item.title} />
        </ModSlot>
      );
    case "channels":
      return (
        <ModSlot name="sidebar.channels">
          <SidebarChannels title={item.title} />
        </ModSlot>
      );
    case "files":
      return (
        <ModSlot name="sidebar.files">
          <SidebarFiles title={item.title} />
        </ModSlot>
      );
    default:
      return null;
  }
}

function CanvasRow({ title }: { title: string }) {
  const active = useBolsterHqStore((s) => s.view === "canvas");
  const online = useBolsterHqStore(
    (s) => s.people.filter((p) => p.online).length,
  );
  const switchView = useBolsterHqStore((s) => s.switchView);
  return (
    <NavRow
      icon={<FaIcon name="grid" className="w-4 h-4 shrink-0" />}
      label={title}
      active={active}
      onClick={() => switchView("canvas")}
      end={<NavCount>{online} live</NavCount>}
    />
  );
}

function ChiefOfStaffFrontDoor() {
  const agents = useBolsterHqStore((s) => s.agents);
  const view = useBolsterHqStore((s) => s.view);
  const activeDmId = useBolsterHqStore((s) => s.activeDmId);
  const openDm = useBolsterHqStore((s) => s.openDm);
  const chief =
    agents.find((a) => a.id === "ceo") ??
    agents.find((a) => a.id === "coo") ??
    null;
  if (!chief) return null;
  const active = view === "dm" && activeDmId === `agent:${chief.id}`;
  return (
    <button
      type="button"
      onClick={() => openDm(`agent:${chief.id}`)}
      className="w-full text-left px-2.5 py-2 rounded-(--b-radius-control) transition flex items-center gap-2.5"
      style={{
        background: active ? "var(--b-selected-bg)" : "var(--b-white)",
        boxShadow: "var(--b-shadow-sm)",
        border: active
          ? "1px solid var(--b-blueprint-100)"
          : "1px solid var(--b-line-card)",
      }}
    >
      <MiniAgentAvatar agent={chief} size={28} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span
            className="text-xs font-medium truncate"
            style={{ color: "var(--b-pitch)" }}
          >
            Bolton · {chief.name}
          </span>
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{
              background:
                chief.status === "working"
                  ? "var(--b-blueprint)"
                  : "var(--b-success-ink)",
            }}
          />
        </span>
        <span
          className="block text-[11px] truncate"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {chief.task || "Ask anything or route work"}
        </span>
      </span>
    </button>
  );
}

function MyDayRow({ title }: { title: string }) {
  const active = useBolsterHqStore((s) => s.view === "myday");
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const open = useBolsterHqStore(
    (s) =>
      s.tasks.filter(
        (t) => t.assigneeId === s.currentUserId && t.status !== "done",
      ).length,
  );
  const needsYou = useGovernanceStore(
    (s) =>
      s.pending.filter(
        (item) => !item.ownerId || item.ownerId === currentUserId,
      ).length,
  );
  const switchView = useBolsterHqStore((s) => s.switchView);
  return (
    <NavRow
      icon={<FaIcon name="checkSquare" className="w-4 h-4 shrink-0" />}
      label={title}
      active={active}
      onClick={() => switchView("myday")}
      end={
        needsYou > 0 ? (
          <span
            className="px-1.5 py-0.5 rounded-full text-[11px] font-medium tabular-nums"
            style={{
              background: "var(--b-bolster)",
              color: "#111111",
            }}
          >
            {needsYou} need you
          </span>
        ) : (
          <NavCount>{open}</NavCount>
        )
      }
    />
  );
}

function ModPageRow({ item }: { item: SidebarItem }) {
  const found = useModPages().find(({ key }) => modItemId(key) === item.id);
  const active = useBolsterHqStore(
    (s) => s.view === "mod" && s.activeModPage === found?.key,
  );
  const openModPage = useBolsterHqStore((s) => s.openModPage);
  if (!found) return null;
  return (
    <NavRow
      icon={<FaIcon name={found.page.icon} className="w-4 h-4 shrink-0" />}
      label={item.title}
      active={active}
      onClick={() => openModPage(found.key)}
    />
  );
}

/* Opens directly inside Bolster HQ's Arc-style embedded browser pane (full view by default,
   or external browser on Cmd/Ctrl-click). Previously always kicked out to an external browser. */
function AppRow({ item }: { item: SidebarItem }) {
  const url = webAddress(item.url ?? "");
  const view = useBolsterHqStore((s) => s.view);
  const activeTab = useWorkspaceBrowser((s) => s.activeTab);
  const viewMode = useWorkspaceBrowser((s) => s.viewMode);
  const nav = useWorkspaceBrowser((s) => s.tabNav[item.id]);
  if (!url) return null;
  const away = Boolean(nav && isAwayFromSaved(url, nav.url));
  const shownUrl = away && nav ? nav.url : url;
  const shownLabel = away && nav?.title ? `/ ${nav.title}` : item.title;
  const active =
    activeTab?.sidebarItemId === item.id &&
    (view === "browser" || viewMode === "split");
  return (
    <NavRow
      icon={
        <AppLogo
          appId={away ? undefined : item.appId}
          name={away && nav?.title ? nav.title : item.title}
          url={shownUrl}
          size={20}
        />
      }
      label={shownLabel}
      active={active}
      end={
        item.private ? (
          <FaIcon name="lock" className="w-3 h-3 shrink-0 opacity-55" />
        ) : undefined
      }
      href={shownUrl}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey) {
          if (isTauriRuntime()) {
            e.preventDefault();
            void openExternalUrl(shownUrl);
          }
          return;
        }
        e.preventDefault();
        openWorkspaceTab(
          {
            id: item.id,
            title: away && nav?.title ? nav.title : item.title,
            url: shownUrl,
            appId: item.appId,
            sidebarItemId: item.id,
          },
          "full",
        );
      }}
    />
  );
}
