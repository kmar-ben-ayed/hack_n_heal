import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "HackNHeal · Espace médecin" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <header className="top">
          <strong>HackNHeal</strong> <span className="muted">Espace médecin</span>
          <span className="sim">Démo · données simulées</span>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
