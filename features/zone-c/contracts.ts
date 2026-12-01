import { z } from "zod";

/**
 * Zone C payload schemas for its journal entry types ("c.*").
 * Add one schema per entry type; other zones may read these entries through core/journal.
 */
export const EntryTypes = {
  // "c.example": z.object({ ... }),
} satisfies Record<`c.${string}`, z.ZodTypeAny>;
