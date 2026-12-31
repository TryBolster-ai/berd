import { useEffect, useMemo, useRef, useState } from "react";
import { openAppsLauncher, openAppsMarketplace } from "../apps/useApps";
import { hasFileServer } from "../files/api";
import { makeNew } from "../files/drive/actions";
import { openDialog } from "../files/drive/dialogs";
import { usePaletteFiles } from "../files/drive/paletteFiles";
import { FileIcon } from "../files/FileIcon";
import { type HqFile, titleOf } from "../files/types";
import { afterMenu } from "../files/ui/Menu";
import { dmThreadKey } from "../lib/directMessages";
import {
  jumpToNextLocalChange,
  useLocalChangesSummary,
} from "../store/localChangesSummary";
import {
  openAllProducts,
  openProduct,
  openSystems,
  useProducts,
} from "../products/useProducts";
import { openMarketing, useMarketing } from "../marketing/useMarketing";
import { openSocial, useSocial } from "../social/useSocial";
import {
  canUserSeeAgent,
  canUserSeeChannel,
  useBolsterHqStore,
} from "../store/useBolsterHqStore";
import { FaIcon } from "./FaIcon";

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  meta: string;
  icon: "channel" | "person" | "agent" | "task" | "action" | "product" | "code";
  /** Shows this file's own icon instead. */
  file?: HqFile;
  onSelect: () => void;
}

export function CommandPalette() {
  const open = useBolsterHqStore((s) => s.commandPaletteOpen);
  const setOpen = useBolsterHqStore((s) => s.setCommandPaletteOpen);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const theme = useBolsterHqStore((s) => s.theme);
  const simulateOffline = useBolsterHqStore((s) => s.simulateOffline);
  const channels = useBolsterHqStore((s) => s.channels);
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const tasks = useBolsterHqStore((s) => s.tasks);
  const productsHome = useProducts((s) => s.home);
  const marketingHubs = useMarketing((s) => s.hubs);
  const socialHubs = useSocial((s) => s.hubs);
  const localChanges = useLocalChangesSummary((s) => s.items);
  const setShortcutsOpen = useLocalChangesSummary((s) => s.setShortcutsOpen);

  const openChannel = useBolsterHqStore((s) => s.openChannel);
  const openDm = useBolsterHqStore((s) => s.openDm);
  const sendText = useBolsterHqStore((s) => s.sendText);
  const switchView = useBolsterHqStore((s) => s.switchView);
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  const openFile = useBolsterHqStore((s) => s.openFile);
  const toggleTheme = useBolsterHqStore((s) => s.toggleTheme);
  const setSimulateOffline = useBolsterHqStore((s) => s.setSimulateOffline);
  const flushOutbox = useBolsterHqStore((s) => s.flushOutbox);

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // Nothing is looked for while the palette is closed.
  const files = usePaletteFiles(open ? query : "");

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [
      ...(localChanges.length > 0
        ? [
            {
              id: "act-next-change",
              group: "Coding here",
              label: "Next change that needs you",
              meta: "⌥J · Jump to the next waiting or finished local change",
              icon: "code" as const,
              onSelect: () => {
                jumpToNextLocalChange();
              },
            },
          ]
        : []),
      ...localChanges.map((item) => {
        const productName =
          productsHome?.products.find((p) => p.id === item.productId)?.name ??
          "Product";
        return {
          id: `code-${item.changeId}`,
          group: "Coding here",
          label: item.title,
          meta: `${productName} · ${item.status}`,
          icon: "code" as const,
          onSelect: () =>
            openProduct(item.productId, {
              tab: "code",
              codingId: item.changeId,
            }),
        };
      }),
      {
        id: "nav-all-products",
        group: "Products",
        label: "All products",
        meta: "Every product, bug & change",
        icon: "product",
        onSelect: openAllProducts,
      },
      ...(productsHome?.products ?? []).map((p) => ({
        id: `prod-${p.id}`,
        group: "Products",
        label: p.name,
        meta: p.covers || "Product",
        icon: "product" as const,
        onSelect: () => openProduct(p.id),
      })),
      ...marketingHubs.map((m) => ({
        id: `mkt-${m.id}`,
        group: "Marketing",
        label: m.name,
        meta: `${m.connectedPlatforms.length} channels · ${m.blendedRoas}x ROAS · ${m.domain}`,
        icon: "action" as const,
        onSelect: () => openMarketing(m.id),
      })),
      ...socialHubs.map((s) => ({
        id: `soc-${s.id}`,
        group: "Social",
        label: s.name,
        meta: `${s.myPendingCount} ready to post · ${s.brandHandle} · ${s.domain}`,
        icon: "action" as const,
        onSelect: () => openSocial(s.id),
      })),
      {
        id: "nav-canvas",
        group: "Workspace",
        label: "HQ canvas",
        meta: "Live spatial team & agent floor",
        icon: "action",
        onSelect: () => switchView("canvas"),
      },
      {
        id: "nav-myday",
        group: "Workspace",
        label: "My day",
        meta: "Daily notepad & synced tasks",
        icon: "task",
        onSelect: () => switchView("myday"),
      },
      ...(hasFileServer()
        ? [
            {
              id: "act-new-page",
              group: "Actions",
              label: "New page",
              meta: "Opens ready to type",
              icon: "action" as const,
              onSelect: () => void makeNew("page", { parentId: null }),
            },
            {
              id: "act-from-template",
              group: "Actions",
              label: "New from a template",
              meta: "A page or database that is set up already",
              icon: "action" as const,
              onSelect: afterMenu(() =>
                openDialog({ kind: "templates", to: { parentId: null } }),
              ),
            },
          ]
        : []),
      {
        id: "act-theme",
        group: "Actions",
        label:
          theme === "dark" ? "Switch to light mode" : "Switch to dark mode",
        meta: "Appearance",
        icon: "action",
        onSelect: toggleTheme,
      },
      {
        id: "act-offline",
        group: "Actions",
        label: simulateOffline
          ? "Reconnect and flush offline queue"
          : "Simulate offline mode",
        meta: "Local-first IndexedDB outbox",
        icon: "action",
        onSelect: () => {
          setSimulateOffline(!simulateOffline);
          if (simulateOffline) void flushOutbox();
        },
      },
      {
        id: "nav-add-app",
        group: "Workspace",
        label: "Add app",
        meta: "Pin tools to your sidebar, enter a website, or ask HQ",
        icon: "action",
        onSelect: () => openAppsLauncher(),
      },
      {
        id: "nav-apps",
        group: "Workspace",
        label: "Open apps",
        meta: "Connect GitHub, an AI account and other integrations",
        icon: "action",
        onSelect: () => openAppsMarketplace(),
      },
      {
        id: "nav-settings",
        group: "Workspace",
        label: "Open settings",
        meta: "Members, design systems, brain, harnesses, models & vault",
        icon: "action",
        onSelect: () => openSettings("general"),
      },
      {
        id: "nav-design-systems",
        group: "Settings",
        label: "Design systems",
        meta: "Colours, typography, corners, spacing & rules",
        icon: "action",
        onSelect: () => openSystems(),
      },
      {
        id: "act-shortcuts",
        group: "Actions",
        label: "Keyboard shortcuts",
        meta: "⌘/ · All coding and navigation keys",
        icon: "action",
        onSelect: () => setShortcutsOpen(true),
      },
    ];

    for (const ch of channels.filter((c) =>
      canUserSeeChannel(c, currentUserId),
    )) {
      list.push({
        id: `ch-${ch.id}`,
        group: "Channels",
        label: `#${ch.name}`,
        meta: ch.desc,
        icon: "channel",
        onSelect: () => openChannel(ch.id, "chat"),
      });
    }

    for (const p of people) {
      list.push({
        id: `p-${p.id}`,
        group: "People",
        label: p.name,
        meta: `${p.role} · ${p.activity}`,
        icon: "person",
        onSelect: () => openDm(`person:${p.id}`),
      });
    }

    for (const a of agents.filter((x) => canUserSeeAgent(x, currentUserId))) {
      list.push({
        id: `a-${a.id}`,
        group: "Agents",
        label: `${a.handle} (${a.name})`,
        meta: `${a.harness} · ${a.task}`,
        icon: "agent",
        onSelect: () => openDm(`agent:${a.id}`),
      });
    }

    for (const t of tasks.slice(0, 12)) {
      list.push({
        id: `task-${t.id}`,
        group: "Tasks",
        label: t.title,
        meta: `${t.id} · ${t.due}`,
        icon: "task",
        onSelect: () =>
          t.channelId ? openChannel(t.channelId, "tasks") : switchView("myday"),
      });
    }

    return list;
  }, [
    agents,
    channels,
    currentUserId,
    flushOutbox,
    localChanges,
    marketingHubs,
    socialHubs,
    openChannel,
    openDm,
    openSettings,
    people,
    productsHome,
    setShortcutsOpen,
    setSimulateOffline,
    simulateOffline,
    switchView,
    tasks,
    theme,
    toggleTheme,
  ]);

  const chiefAgent = useMemo(
    () =>
      agents.find((a) => a.id === "ceo") ??
      agents.find((a) => a.id === "coo") ??
      agents[0] ??
      null,
    [agents],
  );

  /* The last files come first before anyone types, because that is what most people
     open this for. After that, asking Chief of Staff sits at the top when typing a
     natural-language prompt, followed by direct name matches and file matches. */
  const filtered = useMemo(() => {
    const raw = query.trim();
    const q = raw.toLowerCase();
    const found = files.map(
      ({ file, about }): PaletteItem => ({
        id: `file-${file.id}`,
        group: "Files",
        label: titleOf(file),
        meta: about,
        icon: "action",
        file,
        onSelect: () => openFile(file.id),
      }),
    );
    if (!q) return [...found, ...items].slice(0, 14);
    const askChief: PaletteItem[] = chiefAgent
      ? [
          {
            id: "act-ask-bolton",
            group: "Chief of staff",
            label: `Ask Bolton (${chiefAgent.handle}): ${raw}`,
            meta: "Dispatches directly to Chief of staff and opens the thread",
            icon: "agent",
            onSelect: () => {
              const dmKey = `agent:${chiefAgent.id}`;
              openDm(dmKey);
              void sendText(dmThreadKey(dmKey, currentUserId), raw);
            },
          },
        ]
      : [];
    const named = items.filter((i) => i.label.toLowerCase().includes(q));
    const others = items.filter(
      (i) =>
        !named.includes(i) &&
        (i.meta.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)),
    );
    return [...askChief, ...named.slice(0, 8), ...found, ...others].slice(
      0,
      16,
    );
  }, [
    chiefAgent,
    currentUserId,
    files,
    items,
    openDm,
    openFile,
    query,
    sendText,
  ]);

  if (!open) return null;

  const renderIcon = (item: PaletteItem) => {
    if (item.file) return <FileIcon file={item.file} className="w-3.5 h-3.5" />;
    if (item.id === "act-new-page")
      return <FaIcon name="fileText" className="w-3.5 h-3.5" />;
    if (item.id === "act-theme")
      return (
        <FaIcon
          name={theme === "dark" ? "sun" : "moon"}
          className="w-3.5 h-3.5"
        />
      );
    if (item.id === "act-offline")
      return (
        <FaIcon
          name={simulateOffline ? "wifi" : "wifiOff"}
          className="w-3.5 h-3.5"
        />
      );
    if (item.id === "nav-canvas")
      return <FaIcon name="grid" className="w-3.5 h-3.5" />;
    if (item.id === "nav-settings")
      return <FaIcon name="settings" className="w-3.5 h-3.5" />;
    switch (item.icon) {
      case "product":
        return <FaIcon name="box" className="w-3.5 h-3.5" />;
      case "code":
        return <FaIcon name="code" className="w-3.5 h-3.5" />;
      case "channel":
        return <FaIcon name="hash" className="w-3.5 h-3.5" />;
      case "person":
        return <FaIcon name="user" className="w-3.5 h-3.5" />;
      case "agent":
        return <FaIcon name="sparkles" className="w-3.5 h-3.5" />;
      case "task":
        return <FaIcon name="checkSquare" className="w-3.5 h-3.5" />;
      default:
        return <FaIcon name="search" className="w-3.5 h-3.5" />;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4"
      style={{ background: "rgba(0,0,0,0.55)" }}
    >
      <button
        type="button"
        aria-label="Close command palette"
        onClick={() => setOpen(false)}
        className="fixed inset-0 border-0 p-0 bg-transparent"
      />
      <div
        className="relative z-10 w-full max-w-xl b-card overflow-hidden"
        style={{ boxShadow: "var(--b-shadow-md)" }}
      >
        <div
          className="flex items-center gap-2.5 px-3.5 py-3"
          style={{ borderBottom: "1px solid var(--b-pitch-200)" }}
        >
          <FaIcon
            name="search"
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: "var(--b-pitch-500)" }}
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                // Used up, or a dialog under the palette closes with it.
                e.preventDefault();
                setOpen(false);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && filtered[selectedIdx]) {
                e.preventDefault();
                filtered[selectedIdx].onSelect();
                setOpen(false);
              }
            }}
            placeholder="Search or ask Bolton…"
            // Nothing else here takes the keyboard, so no ring has to say that this does.
            className="flex-1 text-sm bg-transparent outline-none [box-shadow:none]"
            style={{ color: "var(--b-pitch)" }}
          />
          <kbd
            className="text-xs px-1.5 py-0.5 rounded-full"
            style={{
              background: "var(--b-cement-200)",
              color: "var(--b-pitch-600)",
              fontFamily: "var(--b-font-mono)",
            }}
          >
            Esc
          </kbd>
        </div>
        <div className="max-h-80 overflow-y-auto b-scroll p-1.5">
          {filtered.length === 0 ? (
            <div
              className="py-8 text-center text-xs"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Nothing found. Try other words.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => {
                  item.onSelect();
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-2 rounded-(--b-radius) flex items-center justify-between gap-3 transition"
                style={{
                  background:
                    idx === selectedIdx ? "var(--b-cement-200)" : "transparent",
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span style={{ color: "var(--b-pitch-600)" }}>
                    {renderIcon(item)}
                  </span>
                  <div className="min-w-0">
                    <div
                      className="text-xs font-medium truncate"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {item.label}
                    </div>
                    <div
                      className="text-xs truncate"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {item.meta}
                    </div>
                  </div>
                </div>
                <span
                  className="text-xs shrink-0"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {item.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
