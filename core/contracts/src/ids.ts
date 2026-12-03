import { z } from "zod";

export const ZoneId = z.enum(["core", "zone-a", "zone-b", "zone-c"]);
export type ZoneId = z.infer<typeof ZoneId>;

/** Disease profiles are set by the doctor at account creation (PDF part 0), never inferred. */
export const DiseaseProfile = z.enum(["lupus", "rheumatoid-arthritis", "behcet", "sjogren", "sarcoidosis", "spondyloarthritis", "diabetes-t1", "diabetes-t2", "corticotherapy"]);
export type DiseaseProfile = z.infer<typeof DiseaseProfile>;

/** Age band changes presentation and autonomy only, never medical rules. Bounds to be validated by the med team. */
export const AgeBand = z.enum(["child", "teen", "adult", "senior"]);
export type AgeBand = z.infer<typeof AgeBand>;

/** Sex as declared by the doctor at account creation (PDF part 0). Optional; never inferred. */
export const Sex = z.enum(["female", "male"]);
export type Sex = z.infer<typeof Sex>;

export const Locale = z.enum(["ar", "fr", "ar-TN"]); // ar-TN = Tunisian Darija
export type Locale = z.infer<typeof Locale>;

export const PatientId = z.string().uuid().brand<"PatientId">();
export type PatientId = z.infer<typeof PatientId>;

export const EntryId = z.string().uuid().brand<"EntryId">();
export type EntryId = z.infer<typeof EntryId>;
