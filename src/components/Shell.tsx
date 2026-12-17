"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "./icons";
import { initials } from "@/lib/format";
import { roleLabel } from "@/lib/types";

type NavItem = { href: string; label: string; icon: string };

const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Intelligence",
    items: [
      { href: "/", label: "Overview", icon: "overview" },
      { href: "/revenue", label: "Revenue", icon: "revenue" },
      { href: "/transactions", label: "Transactions", icon: "transactions" },
      { href: "/goals", label: "Goals & Targets", icon: "goals" },
      { href: "/streams", label: "Revenue Streams", icon: "streams" },
      { href: "/sales", label: "Sales Performance", icon: "sales" },
      { href: "/clients", label: "Clients & Deals", icon: "clients" },
      { href: "/subscriptions", label: "Subscriptions", icon: "subscriptions" },
    ],
  },
  {
    label: "Finance",
    items: [
      { href: "/expenses", label: "Expenses", icon: "expenses" },
      { href: "/forecasting", label: "Forecasting", icon: "forecast" },
      { href: "/reports", label: "Reports", icon: "reports" },
    ],
  },
  {
    label: "Workspace",
    items: [
      { href: "/notifications", label: "Notifications", icon: "notifications" },
      { href: "/team", label: "Team Management", icon: "team" },
      { href: "/settings", label: "Settings", icon: "settings" },
    ],
  },
];

export function Sidebar({ unread, demo, companyName }: { unread: number; demo: boolean; companyName: string }) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

  return (
    <aside className="sidebar">
      <Link href="/" className="brand">
        <span className="brand-mark">CF</span>
        <span>
          <span className="brand-name">{companyName || "Coeso Finance"}</span>
          <span className="brand-sub" style={{ display: "block" }}>
            Revenue Intelligence
          </span>
        </span>
      </Link>
      {GROUPS.map((group) => (
        <div key={group.label}>
          <div className="nav-label">{group.label}</div>
          {group.items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`nav-item ${isActive(item.href) ? "active" : ""}`}
            >
              <Icon name={item.icon} size={16} />
              {item.label}
              {item.href === "/notifications" && unread > 0 && <span className="nav-badge">{unread}</span>}
            </Link>
          ))}
        </div>
      ))}
      <div className="sidebar-footer">
        {demo && (
          <div
            style={{
              fontSize: 10.5,
              color: "var(--gold)",
              background: "var(--gold-soft)",
              border: "1px solid rgba(197,161,91,0.25)",
              borderRadius: 8,
              padding: "6px 9px",
              marginBottom: 10,
              lineHeight: 1.4,
            }}
          >
            Demo workspace — fictional sample data only.
          </div>
        )}
        <div className="small muted truncate" style={{ padding: "0 4px" }}>
          {companyName || "Coeso Finance"} v1.0
        </div>
      </div>
    </aside>
  );
}

export function Topbar({
  user,
  unread,
  quickAdd,
  companyName,
}: {
  user: { name: string; role: string; email: string };
  unread: number;
  quickAdd: React.ReactNode;
  companyName: string;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [dateLabel, setDateLabel] = useState("");
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    setDateLabel(
      new Date().toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    );
  }, []);

  const role = roleLabel(user.role);

  return (
    <header className="topbar">
      <button
        type="button"
        className="icon-btn menu-btn"
        onClick={() => document.body.classList.toggle("nav-open")}
        aria-label="Toggle navigation"
      >
        <Icon name="menu" size={16} />
      </button>
      <form
        className="topbar-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
        }}
      >
        <Icon name="search" size={14} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search transactions, clients, deals…"
          aria-label="Global search"
        />
      </form>
      <span className="date-chip">{dateLabel}</span>
      <div className="topbar-actions">
        <Link href="/notifications" className="icon-btn" aria-label="Notifications" title="Notification centre">
          <Icon name="bell" size={15} />
          {unread > 0 && <span className="icon-dot">{unread > 99 ? "99+" : unread}</span>}
        </Link>
        {quickAdd}
        <div style={{ position: "relative" }}>
          <button
            type="button"
            className="btn"
            style={{ padding: "4px 8px 4px 4px", gap: 8 }}
            onClick={() => setMenu((m) => !m)}
            title={companyName}
          >
            <span className="avatar">{initials(user.name)}</span>
            <span className="profile-text" style={{ textAlign: "left", lineHeight: 1.2 }}>
              <span style={{ display: "block", fontSize: 12, fontWeight: 550 }}>{user.name.split(" ")[0]}</span>
              <span style={{ display: "block", fontSize: 10, color: "var(--muted)" }}>{role}</span>
            </span>
            <Icon name="down" size={12} />
          </button>
          {menu && (
            <>
              <div
                style={{ position: "fixed", inset: 0, zIndex: 40 }}
                onClick={() => setMenu(false)}
                aria-hidden="true"
              />
              <div
                className="card"
                style={{ position: "absolute", right: 0, top: "calc(100% + 8px)", width: 226, zIndex: 50, padding: 6 }}
              >
                <div style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)" }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{user.name}</div>
                  <div className="small muted truncate">{user.email}</div>
                  <div className="small gold" style={{ marginTop: 3 }}>
                    {role}
                  </div>
                </div>
                <Link href="/settings" className="nav-item" style={{ margin: "4px 0" }} onClick={() => setMenu(false)}>
                  <Icon name="settings" size={15} /> Settings
                </Link>
                <Link href="/team" className="nav-item" style={{ margin: "4px 0" }} onClick={() => setMenu(false)}>
                  <Icon name="team" size={15} /> Team
                </Link>
                <form action="/api/auth/logout" method="post">
                  <button type="submit" className="nav-item" style={{ width: "100%", background: "none", border: "none", cursor: "pointer" }}>
                    <Icon name="logout" size={15} /> Sign out
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function NavScrim() {
  return (
    <div
      className="nav-scrim"
      onClick={() => document.body.classList.remove("nav-open")}
      aria-hidden="true"
    />
  );
}
