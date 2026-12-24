import { useMemo, useState } from "react";
import { AppLogo } from "../../apps/AppLogo";
import { webAddress } from "../../apps/webAddress";
import { useMay } from "../../lib/permissions";
import {
  ABOVE_STUFF,
  arrangeSidebar,
  modItemId,
  stuffItem,
} from "../../lib/sidebarLayout";
import { useModPages } from "../../mods/ModHost";
import { ModSlot } from "../../mods/ModSlot";
import { openExternalUrl, isTauriRuntime } from "../../platform/bridge";
import { SidebarProducts } from "../../products/SidebarProducts";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { StuffSection } from "../../stuff/StuffSection";
import type { SidebarItem } from "../../types";
import { FaIcon } from "../FaIcon";
import { DirectMessages } from "./DirectMessages";
import { NavCount, NavRow } from "./NavRow";
import { SidebarChannels } from "./SidebarChannels";
import { SidebarEditor } from "./SidebarEditor";
import { SidebarFavourites, SidebarFiles } from "./SidebarFiles";

/** The sidebar as the company has arranged it, hidden items included. */
export function useSidebarItems() {
  const stored = useBolsterHqStore((s) => s.sidebarItems);
  const pages = useModPages().filter(({ page }) => !page.replaces);
  return arrangeSidebar(
    stored,
    pages.map(({ key, page }) => ({ key, title: page.title })),
  );
}

/** "Stuff", which is on for the whole company when it is not hidden. */
export function useStuffItem() {
  const stored = useBolsterHqStore((s) => s.sidebarItems);
  return useMemo(() => stuffItem(stored), [stored]);
}

/* Everything between the top bar and Settings. The order, names and added apps
   are the same for the whole company. Which sections are folded, and direct
   messages, are each person's own. With "Stuff" on, all but the first items are in
   that one section instead. */
export function WorkspaceSidebar() {
  const [editing, setEditing] = useState(false);
  const mayEdit = useMay("sidebar");
  const items = useSidebarItems();
  const view = useBolsterHqStore((s) => s.view);
  const switchView = useBolsterHqStore((s) => s.switchView);

  const stuff = useStuffItem();

  if (editing && mayEdit)
    return (
      <SidebarEditor
        items={items}
        stuff={stuff}
        onDone={() => setEditing(false)}
      />
    );

  const isAbove = (i: SidebarItem) =>
    stuff.hidden || ABOVE_STUFF.includes(i.id);
  const shown = groups(items.filter((i) => !i.hidden && isAbove(i)));
  // Below the first single items, where mods have always added to the top.
  const top = shown[0] && !isSection(shown[0][0]) ? 1 : 0;
  const draw = (group: SidebarItem[]) => (
    <div key={group[0].id} className="space-y-0.5">
      {group.map((item) => (
        <Item key={item.id} item={item} />
      ))}
    </div>
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-2.5 space-y-4">
      {shown.slice(0, top).map(draw)}
      <ModSlot name="sidebar.top" />
      {shown.slice(top).map(draw)}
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
      {mayEdit && (
        <div className="flex items-center gap-1" data-mod-safe>
          <NavRow
            quiet
            icon={<FaIcon name="plus" className="w-4 h-4 shrink-0" />}
            label="Add app"
            active={view === "apps"}
            onClick={() => switchView("apps")}
          />
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="shrink-0 p-2 rounded-(--b-radius) b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
            title="Edit sidebar"
            aria-label="Edit sidebar"
          >
            <FaIcon name="pencil" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <ModSlot name="sidebar.directMessages">
        <DirectMessages />
      </ModSlot>
      <ModSlot name="sidebar.bottom" />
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

function MyDayRow({ title }: { title: string }) {
  const active = useBolsterHqStore((s) => s.view === "myday");
  const open = useBolsterHqStore(
    (s) =>
      s.tasks.filter(
        (t) => t.assigneeId === s.currentUserId && t.status !== "done",
      ).length,
  );
  const switchView = useBolsterHqStore((s) => s.switchView);
  return (
    <NavRow
      icon={<FaIcon name="checkSquare" className="w-4 h-4 shrink-0" />}
      label={title}
      active={active}
      onClick={() => switchView("myday")}
      end={<NavCount>{open}</NavCount>}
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

/* Opens in a window of its own. Most of these sites refuse to be shown inside
   another page, and their sign-in belongs to the person, not to HQ. */
function AppRow({ item }: { item: SidebarItem }) {
  const url = webAddress(item.url ?? "");
  if (!url) return null;
  return (
    <NavRow
      icon={<AppLogo appId={item.appId} name={item.title} size={20} />}
      label={item.title}
      href={url}
      onClick={(e) => {
        if (!isTauriRuntime()) return;
        e.preventDefault();
        void openExternalUrl(url);
      }}
    />
  );
}
