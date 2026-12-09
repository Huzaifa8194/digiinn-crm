"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { NavProgress } from "@/components/nav-progress";
import {
  ListChecks,
  Tray,
  Handshake,
  Buildings,
  ShieldCheckered,
  ArrowsClockwise,
  UsersThree,
  Waveform,
  Eye,
  IdentificationBadge,
  Broadcast,
  BookOpenText,
  SignOut,
  List,
} from "@phosphor-icons/react";

export type NavItem = {
  href: string;
  label: string;
  /** One plain sentence shown as the tooltip, e.g. "Everything you need to do today". */
  hint?: string;
  icon: keyof typeof ICONS;
  count?: number;
  alert?: boolean;
  admin?: boolean;
};

const ICONS = {
  today: ListChecks,
  inbox: Tray,
  pipeline: Handshake,
  accounts: Buildings,
  engagements: ShieldCheckered,
  radar: ArrowsClockwise,
  bench: UsersThree,
  wire: Waveform,
  watchtower: Eye,
  users: IdentificationBadge,
  live: Broadcast,
  guide: BookOpenText,
};

export function Wordmark() {
  return (
    <>
      <svg width="22" height="26" viewBox="0 0 22 26" aria-hidden>
        <rect x="2" y="6" width="3" height="20" fill="#FFC629" />
        <rect x="9.5" y="6" width="3" height="20" fill="#FFC629" />
        <rect x="17" y="6" width="3" height="20" fill="#FFC629" />
        <rect x="1" y="2" width="9.5" height="2.4" fill="#fff" />
        <rect x="11.5" y="2" width="9.5" height="2.4" fill="#fff" />
      </svg>
      <b>
        Digiinn360<small>CRM</small>
      </b>
    </>
  );
}

export function Shell({
  nav,
  user,
  week,
  weeks,
  quarter,
  logout,
  strip,
  liveBar,
  attrs,
  children,
}: {
  nav: NavItem[];
  user: { name: string; initials: string; role: string; title: string };
  week: number;
  weeks: number;
  quarter: string;
  logout: () => Promise<void>;
  strip: React.ReactNode;
  liveBar?: React.ReactNode;
  /** The person's chosen look for the whole app (data-look, data-accent…). */
  attrs?: Record<string, string | undefined>;
  children: React.ReactNode;
}) {
  const path = usePathname();
  // The drawer remembers which page it was opened on, so navigating closes it without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const setOpen = (v: boolean) => setOpenOn(v ? path : null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpenOn(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const main = nav.filter((n) => !n.admin);
  const admin = nav.filter((n) => n.admin);
  const isOn = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

  const link = (n: NavItem) => {
    const Icon = ICONS[n.icon];
    return (
      <Link key={n.href} href={n.href} aria-current={isOn(n.href) ? "page" : undefined} title={n.hint}>
        <Icon size={18} weight={isOn(n.href) ? "fill" : "duotone"} aria-hidden />
        {n.label}
        {n.count ? <span className={`count${n.alert ? " alert" : ""}`}>{n.count}</span> : null}
      </Link>
    );
  };

  return (
    <div className={`app${open ? " nav-open" : ""}`} {...attrs}>
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      <div className="mobile-top">
        <button className="icon-btn" aria-label="Open navigation" aria-expanded={open} onClick={() => setOpen(true)}>
          <List size={22} />
        </button>
        <b>
          Digiinn360<small>CRM</small>
        </b>
      </div>
      <div className="scrim" onClick={() => setOpen(false)} aria-hidden />
      <aside className="rail" aria-label="Main navigation">
        <Link className="brand" href="/pipeline">
          <Wordmark />
        </Link>
        <nav className="nav">
          {main.map(link)}
          {admin.length > 0 && <div className="sep">ADMIN ONLY</div>}
          {admin.map(link)}
          <div className="sep">NEW HERE?</div>
          {link({ href: "/guide", label: "How the CRM works", hint: "A two-minute picture guide to everything here", icon: "guide" })}
        </nav>
        <div className="wk" aria-label={`${quarter}, week ${week} of ${weeks}`}>
          {quarter} · WEEK {week} OF {weeks}
          <div className="bar">
            {Array.from({ length: weeks }, (_, i) => (
              <i key={i} className={i + 1 < week ? "d" : i + 1 === week ? "now" : ""} />
            ))}
          </div>
        </div>
        <div className="user">
          <Link href="/account" className="av" aria-label="Your account">
            {user.initials}
          </Link>
          <div style={{ minWidth: 0 }}>
            <b>{user.name}</b>
            <span>
              {user.role[0].toUpperCase() + user.role.slice(1)} · {user.title}
            </span>
          </div>
          <form action={logout}>
            <button className="icon-btn" aria-label="Sign out" title="Sign out">
              <SignOut size={18} />
            </button>
          </form>
        </div>
      </aside>
      {strip}
      {liveBar ?? <div className="live-bar" hidden />}
      <main className="main" id="main">
        {children}
      </main>
    </div>
  );
}
