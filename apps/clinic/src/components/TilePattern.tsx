/**
 * A light Tunisian tile cue (eight-pointed star lattice), used only on the welcome/login panel
 * as PRODUCT.md allows. Drawn in currentColor at low opacity; purely decorative.
 */
export function TilePattern() {
  return (
    <svg className="auth-pattern" width="100%" height="100%" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="hk-tile" width="64" height="64" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="18" y="18" width="28" height="28" />
            <rect x="18" y="18" width="28" height="28" transform="rotate(45 32 32)" />
            <circle cx="32" cy="32" r="5" />
            <path d="M0 0l12 12M64 0L52 12M0 64l12-12M64 64L52 52" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#hk-tile)" />
    </svg>
  );
}
