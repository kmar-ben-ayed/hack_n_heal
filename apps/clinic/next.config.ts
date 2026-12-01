import type { NextConfig } from "next";

const config: NextConfig = {
  // Workspace packages are shipped as TypeScript source with ".js" import suffixes.
  transpilePackages: ["@hk/contracts", "@hk/i18n", "@hk/ui", "@hk/zone-a", "@hk/zone-b", "@hk/zone-c"],
  webpack(cfg) {
    cfg.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    // Zone manifests also carry the patient app's React Native screens; on the web they resolve to
    // react-native-web. The clinic never renders them, it only needs the imports to load.
    cfg.resolve.alias = { ...cfg.resolve.alias, "react-native$": "react-native-web" };
    return cfg;
  },
};
export default config;
