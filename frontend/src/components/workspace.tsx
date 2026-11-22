"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  Bell, ChartNoAxesCombined, CircleHelp, House, Languages, Monitor, Moon, Sun, Package, Search, Settings, ShoppingCart, Tag, Trash2, Utensils,
} from "lucide-react";
import { campaignStatus, daysUntil, demo, number, restockQuantity } from "@/lib/demo";
import { useDemo } from "./demo-provider";
import { Badge, Empty, Modal } from "./ui";
import { WorkspaceAppearance } from "./workspace-appearance";
import { useLanguage, type Translate } from "@/lib/language";
import { useTheme } from "@/lib/theme";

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

type WorkspaceModal = "search" | "alerts" | "help" | "language";
const WorkspaceActions = createContext<(modal: WorkspaceModal) => void>(() => {});

export function WorkspaceTools() {
  const { language, t } = useLanguage();
  const { theme, setTheme } = useTheme();
  const open = useContext(WorkspaceActions);
  return <div className="workspace-tools panel-form">
    <button type="button" className="button" onClick={() => open("search")}><Search size={17} />{t("Search workspace")}</button>
    <button type="button" className="button" onClick={() => open("alerts")}><Bell size={17} />{t("Notifications")}</button>
    <button type="button" className="button" onClick={() => open("help")}><CircleHelp size={17} />{t("Help & guide")}</button>
    <button type="button" className="button" aria-haspopup="dialog" onClick={() => open("language")}>
      <Languages size={17} aria-hidden="true" /><span>{t("App language")}<small className="language-current" lang={language}>{language === "en" ? "English" : "ไทย"}</small></span>
    </button>
<<<<<<< HEAD
    <WorkspaceAppearance />
=======
    <button type="button" className="button theme-toggle" role="switch" aria-checked={theme === "dark"} aria-label={t("Dark mode")} title={t(theme === "dark" ? "Dark mode" : "Light mode")} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
      {theme === "dark" ? <Moon size={17} aria-hidden="true" /> : <Sun size={17} aria-hidden="true" />}
      <span>{t("Theme")}</span>
      <span className="theme-switch" aria-hidden="true"><span /></span>
    </button>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
  </div>;
}

export function Workspace({ children }: { children: ReactNode }) {
  return <WorkspaceFrame>{children}</WorkspaceFrame>;
}

function WorkspaceFrame({ children }: { children: ReactNode }) {
  const { formatDate, language, setLanguage, t } = useLanguage();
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

  const alerts = makeAlerts(state, t);
  const searchable = [
    ...navigation.map(link => ({ title: t(link.label), category: "Page", href: link.href })),
    { title: t("Ingredients"), category: "Menu", href: "/menu/#ingredients" },
    { title: t("Promotion calendar"), category: "Page", href: "/promotions/calendar/" },
    ...state.menu.map(item => ({ title: item.name, category: "Menu item", href: `/menu/#menu-${item.id}` })),
    ...state.ingredients.map(item => ({ title: item.name, category: "Ingredient", href: `/inventory/#stock-${item.id}` })),
    ...state.campaigns.map(item => ({ title: item.name, category: "Campaign", href: `/promotions/#campaign-${item.id}` })),
  ];
  const results = searchable.filter(item => `${item.title} ${t(item.category)}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 10);

  return <div className={route?.href === "/inventory/" ? "workspace storage-workspace" : "workspace"}>
    <a href="#main-content" className="skip-link">{t("Skip to content")}</a>
    <main id="main-content" className={route?.href === "/inventory/" ? "content storage-content" : "content"}>
      <WorkspaceActions.Provider value={openModal}>{children}</WorkspaceActions.Provider>
    </main>
    <footer className="workspace-footer">
      <nav aria-label={t("Workspace")}>
        {navigation.map(({ label, shortLabel, href, icon: Icon }) =>
          <Link key={href} href={href} aria-label={t(label)} aria-current={route?.href === href ? "page" : undefined}
            className={href === "/" ? "home-tab" : undefined}>
            <span className="nav-icon"><Icon size={20} strokeWidth={1.7} aria-hidden="true" /></span>
            <span className="nav-label-full">{t(label)}</span><span className="nav-label-short">{t(shortLabel)}</span>
          </Link>
        )}
      </nav>
    </footer>
    {modal === "search" && <Modal title={t("Search workspace")} onClose={() => setModal(null)}>
      <div className="search-field full"><Search size={18} aria-hidden="true" /><input type="search" data-modal-autofocus placeholder={t("Search pages, dishes, or ingredients")} value={query} onChange={event => setQuery(event.target.value)} aria-label={t("Search pages, dishes, or ingredients")} /></div>
      {results.length ? <ul className="dialog-list">{results.map(item => <li key={item.href}><WorkspaceLink href={item.href} onClick={() => setModal(null)}><strong>{item.title}</strong><span>{t(item.category)}</span></WorkspaceLink></li>)}</ul> : <Empty message={t("No results match your search.")} />}
    </Modal>}
    {modal === "alerts" && <Modal title={t("Notifications")} description={t("Demo snapshot as of {1}", formatDate(demo.asOf, true))} onClose={() => setModal(null)}>
      {alerts.length ? <ul className="dialog-list">{alerts.map(alert => <li key={alert.id}><WorkspaceLink href={alert.href} onClick={() => setModal(null)}><div><strong>{alert.title}</strong><small>{alert.detail}</small></div><Badge tone={alert.tone}>{t(alert.category)}</Badge></WorkspaceLink></li>)}</ul> : <Empty message={t("There are no items requiring attention.")} />}
    </Modal>}
    {modal === "language" && <Modal title={t("App language")} onClose={() => setModal(null)}>
      <div className="row-buttons">
        {(["en", "th"] as const).map(option => <button key={option} type="button" className={`button${language === option ? " primary" : ""}`}
          aria-pressed={language === option} lang={option} onClick={() => { setLanguage(option); setModal(null); }}>
          {option === "en" ? "English" : "ไทย"}
        </button>)}
      </div>
    </Modal>}
    {modal === "help" && <Modal title={t("Workspace guide")} onClose={() => setModal(null)}>
      <ul className="guide-list">
        <li><strong>{t("Point of Sale")}</strong><span>{t("Record or import sale lines and export daily sales features.")}</span></li>
        <li><strong>{t("Orders & Suppliers")}</strong><span>{t("Review purchase recommendations, edit quantities, manage suppliers, and prepare demo purchase documents.")}</span></li>
        <li><strong>{t("Demand Forecast")}</strong><span>{t("Review weekly projections and download the selected horizon.")}</span></li>
        <li><strong>{t("Storage room")}</strong><span>{t("Switch between shelves and the stock table. Select a box to check its batch or log waste.")}</span></li>
        <li><strong>{t("Waste report")}</strong><span>{t("Review loss by reason and export the filtered waste log.")}</span></li>
        <li><strong>{t("Menu & Margins")}</strong><span>{t("Review recipe costs and save a markup scenario with a reason.")}</span></li>
        <li><strong>{t("Promotions")}</strong><span>{t("Compare a discount or bundle with your margin limits, then submit it for review.")}</span></li>
      </ul>
      <p className="notice">{t("Changes in this demo are saved in this browser. Settings gives you the option to restore the sample data.")}</p>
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

export function makeAlerts(state: ReturnType<typeof useDemo>["state"], t: Translate) {
  const expires = [...state.batches].filter(batch => batch.quantity > 0 && daysUntil(batch.expiry) <= 2).sort((a, b) => a.expiry.localeCompare(b.expiry))
    .flatMap(batch => {
      const ingredient = state.ingredients.find(item => item.id === batch.ingredientId);
      if (!ingredient) return [];
      const days = daysUntil(batch.expiry);
      const when = days < 0 ? t("Expired") : days === 0 ? t("Expires today") : t("Expires in {1} {2}", days, t(days === 1 ? "day" : "days"));
      return [{
        id: batch.id, title: ingredient.name, detail: `${number(batch.quantity, 2)} ${t(ingredient.unit)} · ${when}`,
        href: `/inventory/#stock-${ingredient.id}`, category: days <= 1 ? "Urgent" : "Expiry", tone: days <= 1 ? "red" as const : "info" as const,
      }];
    });
  const restock = state.ingredients.filter(item => restockQuantity(item, state.batches) > 0 && !state.orders.some(order => order.ingredientId === item.id && order.status === "Approved"))
    .map(item => ({ id: item.id, title: item.name, detail: t("{1}-day supplier lead time", item.leadDays), href: `/inventory/#stock-${item.id}`, category: "Low stock", tone: "info" as const }));
  const reviews = state.campaigns.filter(campaign => campaignStatus(campaign) === "Pending").map(campaign => ({
    id: campaign.id, title: campaign.name, detail: t("Awaiting manager review"), href: `/promotions/#campaign-${campaign.id}`, category: "Review", tone: "neutral" as const,
  }));
  return [...expires, ...restock, ...reviews];
}
