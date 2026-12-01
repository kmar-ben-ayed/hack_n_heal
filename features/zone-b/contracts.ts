import { z } from "zod";

/**
 * Zone B payload schemas for its journal entry types ("b.*").
 * Add one schema per entry type; other zones may read these entries through core/journal.
 */
export const EntryTypes = {
  // "b.example": z.object({ ... }),
} satisfies Record<`b.${string}`, z.ZodTypeAny>;
