// Enforces module boundaries: a zone may import core packages and itself, never another zone.
import boundaries from "eslint-plugin-boundaries";
import tsParser from "@typescript-eslint/parser";

export default [
  {
    files: ["**/*.ts", "**/*.tsx"],
    ignores: ["**/node_modules/**", "**/dist/**"],
    languageOptions: { parser: tsParser },
    plugins: { boundaries },
    settings: {
      "boundaries/elements": [
        { type: "app", pattern: "apps/*", capture: ["app"] },
        { type: "core", pattern: "core/*", capture: ["pkg"] },
        { type: "zone", pattern: "features/*", capture: ["zone"] },
      ],
      "import/resolver": { typescript: true },
    },
    rules: {
      "boundaries/element-types": ["error", {
        default: "disallow",
        rules: [
          { from: "app", allow: ["core", "zone"] },
          { from: "core", allow: ["core"] },
          { from: "zone", allow: ["core", ["zone", { zone: "${from.zone}" }]] },
        ],
      }],
    },
  },
  {
    // Belt and braces: zones never import another zone by package name or relative path.
    files: ["features/**/*.ts", "features/**/*.tsx"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: ["@hk/zone-*"], message: "Zones must not import other zones. Use core/contracts and core/journal." },
        { group: ["../../zone-*", "../../../zone-*"], message: "Zones must not import other zones." },
      ] }],
    },
  },
];
