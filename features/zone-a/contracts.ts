import { z } from "zod";

/**
 * Zone A payload schemas for its journal entry types ("a.*").
 * Add one schema per entry type; other zones may read these entries through core/journal.
 */
export const EntryTypes = {
  // "a.example": z.object({ ... }),
} satisfies Record<`a.${string}`, z.ZodTypeAny>;
