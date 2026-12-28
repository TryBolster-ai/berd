import { openAllProducts } from "../products/useProducts";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { openAppsLauncher } from "../apps/useApps";
import { FaIcon, type FaIconName } from "./FaIcon";

/**
 * Native-feeling bottom tab bar shown on phone screens (`md:hidden`) so iOS & Android
 * users can jump between Home, My Day, Products, Apps, and the full sidebar with one thumb.
 */
export function MobileTabBar() {
  const view = useBolsterHqStore((s) => s.view);
  const mobileSidebarOpen = useBolsterHqStore((s) => s.mobileSidebarOpen);
  const switchView = useBolsterHqStore((s) => s.switchView);
  const setMobileSidebarOpen = useBolsterHqStore((s) => s.setMobileSidebarOpen);

  const items: Array<{
    id: string;
    label: string;
    icon: FaIconName;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      id: "home",
      label: "Home",
      icon: "sparkles",
      active: !mobileSidebarOpen && view === "canvas",
      onClick: () => {
        setMobileSidebarOpen(false);
        switchView("canvas");
      },
    },
    {
      id: "myday",
      label: "My Day",
      icon: "calendar",
      active: !mobileSidebarOpen && view === "myday",
      onClick: () => {
        setMobileSidebarOpen(false);
        switchView("myday");
      },
    },
    {
      id: "products",
      label: "Products",
      icon: "box",
      active: !mobileSidebarOpen && view === "product",
      onClick: () => {
        setMobileSidebarOpen(false);
        openAllProducts();
      },
    },
    {
      id: "apps",
      label: "Apps",
      icon: "grid",
      active: !mobileSidebarOpen && view === "apps",
      onClick: () => {
        setMobileSidebarOpen(false);
        openAppsLauncher();
      },
    },
    {
      id: "menu",
      label: "Menu",
      icon: "panelLeft",
      active: mobileSidebarOpen,
      onClick: () => setMobileSidebarOpen(!mobileSidebarOpen),
    },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden shrink-0 flex items-center justify-around px-1 pt-1.5"
      style={{
        background: "var(--b-white)",
        borderTop: "1px solid var(--b-line-card)",
        paddingBottom: "max(0.5rem, env(safe-area-inset-bottom, 0px))",
      }}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={item.onClick}
          aria-current={item.active ? "page" : undefined}
          className="flex flex-col items-center justify-center gap-0.5 min-w-[56px] py-1 rounded-lg transition-colors"
          style={{
            color: item.active ? "var(--b-pitch)" : "var(--b-pitch-500)",
          }}
        >
          <FaIcon name={item.icon} className="w-4 h-4" />
          <span className="text-[10px] font-medium leading-tight">
            {item.label}
          </span>
        </button>
      ))}
    </nav>
  );
}
