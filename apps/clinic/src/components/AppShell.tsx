"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { BrandMark } from "./Brand";
import { Icon, type IconName } from "./Icon";

const NAV: { href: string; label: string; icon: IconName; match: (p: string) => boolean }[] = [
  { href: "/patients", label: "Mes patients", icon: "users", match: (p) => p === "/patients" || (p.startsWith("/patients/") && p !== "/patients/new") },
  { href: "/patients/new", label: "Nouveau patient", icon: "userPlus", match: (p) => p === "/patients/new" },
  { href: "/appointments", label: "Rendez-vous", icon: "calendar", match: (p) => p === "/appointments" },
  { href: "/profile", label: "Mon cabinet", icon: "phone", match: (p) => p === "/profile" },
];

/** Sidebar on desktop, top bar on tablet and phone. The login page has its own full-screen layout. */
export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "/";
  const router = useRouter();
  if (path === "/login" || path === "/signup") return <>{children}</>;

  async function logout() {
    await api.logout();
    router.replace("/login");
  }

  return (
    <div className="shell">
      <header className="sidebar">
        <Link href="/patients" className="brand" aria-label="HackNHeal, espace médecin : mes patients">
          <BrandMark />
          <span className="brand-name">
            HackNHeal
            <span className="brand-sub">Espace médecin</span>
          </span>
        </Link>
        <nav className="nav" aria-label="Navigation principale">
          <span className="nav-label">Cabinet</span>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={n.match(path) ? "page" : undefined}>
              <Icon name={n.icon} />
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span className="sim-label" title="Toutes les données affichées sont fictives">
            <Icon name="info" size={14} />
            Démo<span className="sim-more">&nbsp;· données simulées</span>
          </span>
          <div className="nav">
            <button type="button" onClick={logout}>
              <Icon name="logout" />
              <span className="nav-text">Se déconnecter</span>
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="content">
        <div className="content-inner">{children}</div>
      </main>
    </div>
  );
}
