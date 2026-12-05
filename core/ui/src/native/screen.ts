import { useWindowDimensions } from "react-native";
import { space } from "../tokens.js";

/**
 * How wide the patient screens are, from the window itself: a small phone, a phone, a tablet or a computer.
 * The content column fills a phone and grows on larger screens (with more columns of cards) instead of
 * staying one fixed 560 px strip in the middle of a wide window.
 */
export interface Screen {
  width: number;
  height: number;
  size: "small" | "phone" | "tablet" | "desktop";
  /** Widest the content column gets. On a phone it is the whole window. */
  maxWidth: number;
  /** Space between the window edge and the content. */
  pad: number;
  /** How many cards fit side by side in a grid of tiles (before the patient's text size is counted). */
  columns: number;
}

export function screenFor(width: number, height: number): Screen {
  if (width < 360) return { width, height, size: "small", maxWidth: width, pad: space.md, columns: 1 };
  if (width < 600) return { width, height, size: "phone", maxWidth: width, pad: space.lg, columns: 2 };
  if (width < 1024) return { width, height, size: "tablet", maxWidth: 760, pad: space.xl, columns: 2 };
  return { width, height, size: "desktop", maxWidth: 1000, pad: space.xl, columns: 3 };
}

/** The current screen; updates when the window is resized or the phone is turned. */
export function useScreen(): Screen {
  const { width, height } = useWindowDimensions();
  return screenFor(width, height);
}

/** The width of one tile in a wrapping grid, as a percentage string, with room for the gaps between them. */
export function tileWidth(columns: number): `${number}%` {
  if (columns <= 1) return "100%";
  return `${Math.floor((100 - (columns - 1) * 2.5) / columns * 10) / 10}%`;
}
