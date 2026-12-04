/**
 * The integration surface between zones. Every zone depends on these shapes;
 * no zone depends on another zone. Changes here need Kmar + one zone owner.
 */
export * from "./ids.js";
export * from "./journal.js";
export * from "./summary.js";
export * from "./alerts.js";
export * from "./privacy.js";
export * from "./phone.js";
export * from "./signup.js";
export * from "./appointments.js";
export * from "./manifest.js";
export * from "./patient.js";
export * from "./context.js";
export * from "./api.js";

/** Bump only for breaking changes, agreed by Kmar and the zone owners (docs/decisions/0002). */
export const CONTRACTS_VERSION = 1;
