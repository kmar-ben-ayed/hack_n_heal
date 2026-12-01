import type { NextConfig } from "next";

const config: NextConfig = {
  // Workspace packages are shipped as TypeScript source with ".js" import suffixes.
  transpilePackages: ["@hk/contracts", "@hk/i18n", "@hk/ui", "@hk/zone-a", "@hk/zone-b", "@hk/zone-c"],
  webpack(cfg) {
    cfg.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return cfg;
  },
};
export default config;
