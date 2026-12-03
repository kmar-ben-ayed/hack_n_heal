// Monorepo setup: watch the workspace and let TypeScript sources import "./x.js" (resolved to x.ts).
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
// Never watch build output: the clinic's dev server deletes and rebuilds apps/clinic/.next while it starts,
// and Metro crashed (ENOENT on a vanished folder) when both servers started together.
const builds = /[\\/](\.next|\.turbo)[\\/].*/;
const blocked = config.resolver.blockList;
config.resolver.blockList = [...(Array.isArray(blocked) ? blocked : blocked ? [blocked] : []), builds];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const next = resolve ?? context.resolveRequest;
  if (moduleName.startsWith(".") && moduleName.endsWith(".js")) {
    try {
      return next(context, moduleName.slice(0, -3), platform);
    } catch {}
  }
  return next(context, moduleName, platform);
};
module.exports = config;
