import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const here = path.dirname(fileURLToPath(import.meta.url));

const config: NextConfig = {
  // Workspace packages are shipped as TypeScript source with ".js" import suffixes.
  transpilePackages: ["@hk/contracts", "@hk/i18n", "@hk/ui", "@hk/zone-a", "@hk/zone-b", "@hk/zone-c"],
  // The clinic shows patient data: never framed by another site (clickjacking), no plugins, no sniffing,
  // no referrer sent to other sites. Scripts are not restricted yet: Next.js needs nonces for that.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
  webpack(cfg) {
    cfg.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    // Prefer the web builds of React Native libraries (react-native-svg ships one), as React Native Web does.
    cfg.resolve.extensions = [".web.tsx", ".web.ts", ".web.js", ...(cfg.resolve.extensions ?? [])];
    // Zone manifests also carry the patient app's React Native screens; on the web they resolve to
    // react-native-web. The clinic never renders them, it only needs the imports to load.
    // Zone B's patient screens import expo-gl and expo-image-picker, which ship code Next.js cannot parse:
    // the clinic gets empty stand-ins (it never renders those screens).
    const stubs = path.join(here, "src/lib/expo-stubs.ts");
    cfg.resolve.alias = { ...cfg.resolve.alias, "react-native$": "react-native-web", "expo-gl$": stubs, "expo-image-picker$": stubs };
    return cfg;
  },
};
export default config;
