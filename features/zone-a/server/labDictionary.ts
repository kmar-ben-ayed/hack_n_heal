import type { LabField } from "../ra.js";

/**
 * The knowledge base for reading lab reports (Tunisian and French labs): what each test is called on a
 * report, and how to convert the units labs use into ours. DRAFT, written by the team from usual report
 * layouts: to be reviewed by the med student (names and conversion factors).
 */
export interface LabEntry {
  /** Names found on reports, lowercase without accents; matched as whole words. */
  aliases: string[];
  /** A line containing one of these is about another test (e.g. "clairance de la créatinine"). */
  exclude?: string[];
  /** Unit spellings (lowercase, no spaces) -> factor to our unit (ra.ts LAB_FIELDS). */
  units: Record<string, number>;
  /** When no unit is read: factor guessed from the size of the value (e.g. 6500 white cells = /mm3). */
  byMagnitude?: { above: number; factor: number }[];
}

export const LAB_DICTIONARY: Record<LabField, LabEntry> = {
  crp: {
    aliases: ["crp", "proteine c reactive", "proteine c-reactive", "c reactive protein", "crp us", "crp ultrasensible"],
    units: { "mg/l": 1, "mg/dl": 10 },
  },
  vs: {
    aliases: ["vs", "v.s", "vitesse de sedimentation", "vitesse de sedimentation globulaire", "vsg"],
    exclude: ["2eme heure", "2e heure", "2 eme heure", "2h"],
    units: { mm: 1, "mm/h": 1, "mm/1h": 1, "mm/heure": 1 },
  },
  gb: {
    aliases: ["leucocytes", "globules blancs", "gb", "wbc", "numeration leucocytaire"],
    units: { "g/l": 1, "10^9/l": 1, "10*9/l": 1, "giga/l": 1, "/mm3": 0.001, "/mm³": 0.001, "/µl": 0.001, "/ul": 0.001, "elements/mm3": 0.001, "10^3/µl": 1, "10^3/ul": 1 },
    byMagnitude: [{ above: 200, factor: 0.001 }],
  },
  hb: {
    aliases: ["hemoglobine", "hb", "hgb"],
    exclude: ["glyquee", "a1c", "hba1c", "ccmh", "tcmh"],
    units: { "g/dl": 1, "g/100ml": 1, "g/l": 0.1 },
    byMagnitude: [{ above: 30, factor: 0.1 }],
  },
  plaquettes: {
    aliases: ["plaquettes", "plt", "thrombocytes", "numeration plaquettaire"],
    units: { "g/l": 1, "10^9/l": 1, "10*9/l": 1, "giga/l": 1, "/mm3": 0.001, "/mm³": 0.001, "/µl": 0.001, "/ul": 0.001, "elements/mm3": 0.001, "10^3/µl": 1, "10^3/ul": 1 },
    byMagnitude: [{ above: 3000, factor: 0.001 }],
  },
  asat: {
    aliases: ["asat", "tgo", "sgot", "aspartate aminotransferase", "transaminases asat", "ast"],
    units: { "ui/l": 1, "u/l": 1, "iu/l": 1, "ul/l": 1 },
  },
  alat: {
    aliases: ["alat", "tgp", "sgpt", "alanine aminotransferase", "transaminases alat", "alt"],
    units: { "ui/l": 1, "u/l": 1, "iu/l": 1, "ul/l": 1 },
  },
  creatinine: {
    aliases: ["creatinine", "creatininemie", "creatinine sanguine", "creatinine serique"],
    exclude: ["clairance", "dfg", "debit de filtration", "urinaire", "creatininurie", "ckd-epi", "mdrd", "cockcroft"],
    // "pmol/l", "jmol/l": OCR misreadings of µmol/l.
    units: { "µmol/l": 1, "umol/l": 1, "pmol/l": 1, "jmol/l": 1, "mg/l": 8.84, "mg/dl": 88.4 },
    byMagnitude: [{ above: 0, factor: 8.84 }],
  },
  proteinurie: {
    aliases: ["proteinurie", "proteinurie des 24 heures", "proteinurie des 24h", "proteines urinaires", "proteinurie de 24h"],
    // A ratio (g/g or g/mmol of creatinine) is another test, and a dipstick gives crosses, not g/24h.
    exclude: ["creatininurie", "rapport", "ratio", "/creat", "bandelette", "labstix"],
    units: { "g/24h": 1, "g/24 h": 1, "g/j": 1, "g/24heures": 1, "mg/24h": 0.001, "mg/24 h": 0.001, "mg/j": 0.001 },
  },
};
