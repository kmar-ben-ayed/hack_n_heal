import { useScreen } from "@hk/ui/native";

/**
 * Zone A's question screens follow the window: the whole width of a phone, wider on a tablet or a computer,
 * but never so wide that a line of a question becomes hard to follow.
 */
export function useFormWidth() {
  const screen = useScreen();
  return { maxWidth: Math.min(screen.maxWidth, 760), padding: screen.pad };
}
