import type { ReactNode } from "react";
import { cssVariables, googleFontsHref } from "@hk/ui";
import { AppShell } from "@/components/AppShell";
import "./globals.css";

export const metadata = { title: "TabA3ni · تبعني · Espace médecin" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        {/* react-native-web (zone pages) adds its rules to this element; rendered here so the page hydrates cleanly. */}
        <style id="react-native-stylesheet" suppressHydrationWarning />
        {/* Palette and fonts come from @hk/ui tokens: change core/ui/src/tokens.ts to switch them. */}
        <style dangerouslySetInnerHTML={{ __html: cssVariables() }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={googleFontsHref()} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
