"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  Bell, ChartNoAxesCombined, CircleHelp, House, Package, Search, Settings, ShoppingCart, Tag, Trash2, Utensils, Monitor,
} from "lucide-react";
import { campaignStatus, dateLabel, daysUntil, demo, number, restockQuantity } from "@/lib/demo";
import { useDemo } from "./demo-provider";
import { Badge, Empty, Modal } from "./ui";

const navigation = [
  { label: "Demand Forecast", shortLabel: "Forecast", href: "/forecast/", icon: ChartNoAxesCombined },
  { label: "Menu & Margins", shortLabel: "Menu", href: "/menu/", icon: Utensils },
  { label: "Promotions", shortLabel: "Promos", href: "/promotions/", icon: Tag },
  { label: "Point of Sale", shortLabel: "POS", href: "/pos/", icon: Monitor },
  { label: "Home", shortLabel: "Home", href: "/", icon: House },
  { label: "Orders & Suppliers", shortLabel: "Orders", href: "/purchasing/", icon: ShoppingCart },
  { label: "Storage room", shortLabel: "Stock", href: "/inventory/", icon: Package },
  { label: "Waste report", shortLabel: "Waste", href: "/waste/", icon: Trash2 },
  { label: "Settings", shortLabel: "Settings", href: "/settings/", icon: Settings },
];

type WorkspaceModal = "search" | "alerts" | "help";
const WorkspaceActions = createContext<(modal: WorkspaceModal) => void>(() => {});

export function WorkspaceTools() {
  const open = useContext(WorkspaceActions);
  return <div className="workspace-tools panel-form">
    <button type="button" className="button" onClick={() => open("search")}><Search size={17} />Search workspace</button>
    <button type="button" className="button" onClick={() => open("alerts")}><Bell size={17} />Notifications</button>
    <button type="button" className="button" onClick={() => open("help")}><CircleHelp size={17} />Help &amp; guide</button>
  </div>;
}

export function Workspace({ children }: { children: ReactNode }) {
  return <WorkspaceFrame>{children}</WorkspaceFrame>;
}

function WorkspaceFrame({ children }: { children: ReactNode }) {
  const { state } = useDemo();
  const pathname = usePathname();
  const currentPath = pathname.replace(/\/$/, "");
  const route = navigation.find(link => {
    const path = link.href.replace(/\/$/, "");
    return path === currentPath || (path !== "" && currentPath.startsWith(`${path}/`));
  });
  const [modal, setModal] = useState<WorkspaceModal | null>(null);
  const [query, setQuery] = useState("");

  function openModal(value: WorkspaceModal) {
    if (value === "search") setQuery("");
    setModal(value);
  }
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setQuery("");
        setModal("search");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const alerts = makeAlerts(state);
  const searchable = [
    ...navigation.map(link => ({ title: link.label, category: "Page", href: link.href })),
    { title: "Ingredients", category: "Menu", href: "/menu/#ingredients" },
    { title: "Promotion calendar", category: "Page", href: "/promotions/calendar/" },
    ...state.menu.map(item => ({ title: item.name, category: "Menu item", href: `/menu/#menu-${item.id}` })),
    ...state.ingredients.map(item => ({ title: item.name, category: "Ingredient", href: `/inventory/#stock-${item.id}` })),
    ...state.campaigns.map(item => ({ title: item.name, category: "Campaign", href: `/promotions/#campaign-${item.id}` })),
  ];
  const results = searchable.filter(item => `${item.title} ${item.category}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 10);

  return <div className={route?.href === "/inventory/" ? "workspace storage-workspace" : "workspace"}>
    <a href="#main-content" className="skip-link">Skip to content</a>
    <main id="main-content" className={route?.href === "/inventory/" ? "content storage-content" : "content"}>
      <WorkspaceActions.Provider value={openModal}>{children}</WorkspaceActions.Provider>
    </main>
    <footer className="workspace-footer">
      <nav aria-label="Workspace">
        {navigation.map(({ label, shortLabel, href, icon: Icon }) =>
          <Link key={href} href={href} aria-label={label} aria-current={route?.href === href ? "page" : undefined} className={href === "/" ? "home-tab" : undefined}>
            <span className="nav-icon"><Icon size={20} strokeWidth={1.7} aria-hidden="true" /></span>
            <span className="nav-label-full">{label}</span><span className="nav-label-short">{shortLabel}</span>
          </Link>
        )}
      </nav>
    </footer>
    {modal === "search" && <Modal title="Search workspace" onClose={() => setModal(null)}>
      <div className="search-field full"><Search size={18} aria-hidden="true" /><input type="search" data-modal-autofocus placeholder="Search pages, dishes, or ingredients" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search pages, dishes, or ingredients" /></div>
      {results.length ? <ul className="dialog-list">{results.map(item => <li key={item.href}><WorkspaceLink href={item.href} onClick={() => setModal(null)}><strong>{item.title}</strong><span>{item.category}</span></WorkspaceLink></li>)}</ul> : <Empty message="No results match your search." />}
    </Modal>}
    {modal === "alerts" && <Modal title="Notifications" description={`Demo snapshot as of ${dateLabel(demo.asOf, true)}`} onClose={() => setModal(null)}>
      {alerts.length ? <ul className="dialog-list">{alerts.map(alert => <li key={alert.id}><WorkspaceLink href={alert.href} onClick={() => setModal(null)}><div><strong>{alert.title}</strong><small>{alert.detail}</small></div><Badge tone={alert.tone}>{alert.category}</Badge></WorkspaceLink></li>)}</ul> : <Empty message="There are no items requiring attention." />}
    </Modal>}
    {modal === "help" && <Modal title="Workspace guide" onClose={() => setModal(null)}>
      <ul className="guide-list">
        <li><strong>Orders &amp; Suppliers</strong><span>Review purchase recommendations, edit quantities, manage suppliers, and prepare demo purchase documents.</span></li>
        <li><strong>Demand Forecast</strong><span>Review sample weekly projections and download the selected horizon.</span></li>
        <li><strong>Storage room</strong><span>Switch between shelves and the stock table. Select a box to check its batch or log waste.</span></li>
        <li><strong>Waste report</strong><span>Review loss by reason and export the filtered waste log.</span></li>
        <li><strong>Menu &amp; Margins</strong><span>Review recipe costs and save a markup scenario with a reason.</span></li>
        <li><strong>Promotions</strong><span>Compare a discount or bundle with your margin limits, then submit it for review.</span></li>
      </ul>
      <p className="notice">Changes in this demo are saved in this browser. Settings gives you the option to restore the sample data.</p>
    </Modal>}
  </div>;
}

function WorkspaceLink({ href, onClick, children }: { href: string; onClick: () => void; children: ReactNode }) {
  const pathname = usePathname();
  const [page, fragment] = href.split("#");
  if (fragment && pathname.replace(/\/$/, "") === page.replace(/\/$/, "")) {
    return <a href={`#${fragment}`} onClick={() => {
      onClick();
      if (window.location.hash === `#${fragment}`) window.dispatchEvent(new HashChangeEvent("hashchange"));
    }}>{children}</a>;
  }
  return <Link href={href} onClick={onClick}>{children}</Link>;
}

export function makeAlerts(state: ReturnType<typeof useDemo>["state"]) {
  const expires = [...state.batches].filter(batch => batch.quantity > 0 && daysUntil(batch.expiry) <= 2).sort((a, b) => a.expiry.localeCompare(b.expiry))
    .flatMap(batch => {
      const ingredient = state.ingredients.find(item => item.id === batch.ingredientId);
      if (!ingredient) return [];
      const days = daysUntil(batch.expiry);
      const when = days < 0 ? "Expired" : days === 0 ? "Expires today" : `Expires in ${days} ${days === 1 ? "day" : "days"}`;
      return [{
        id: batch.id, title: ingredient.name, detail: `${number(batch.quantity, 2)} ${ingredient.unit} · ${when}`,
        href: `/inventory/#stock-${ingredient.id}`, category: days <= 1 ? "Urgent" : "Expiry", tone: days <= 1 ? "red" as const : "info" as const,
      }];
    });
  const restock = state.ingredients.filter(item => restockQuantity(item, state.batches) > 0 && !state.orders.some(order => order.ingredientId === item.id && order.status === "Approved"))
    .map(item => ({ id: item.id, title: item.name, detail: `${item.leadDays}-day supplier lead time`, href: `/inventory/#stock-${item.id}`, category: "Low stock", tone: "info" as const }));
  const reviews = state.campaigns.filter(campaign => campaignStatus(campaign) === "Pending").map(campaign => ({
    id: campaign.id, title: campaign.name, detail: "Awaiting manager review", href: `/promotions/#campaign-${campaign.id}`, category: "Review", tone: "neutral" as const,
  }));
  return [...expires, ...restock, ...reviews];
}
