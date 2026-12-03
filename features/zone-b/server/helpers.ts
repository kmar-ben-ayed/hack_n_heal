import type { FastifyReply, FastifyRequest } from "fastify";
import type { ModuleId, PatientWithModules } from "@hk/contracts";

/** What zone B's route modules get from createZoneBRouter. */
export interface RouteHelpers {
  now: () => Date;
  /** The calling patient if one of these modules is on; otherwise answers 404/403 and returns null. */
  patientWith: (req: FastifyRequest, reply: FastifyReply, ...m: ModuleId[]) => Promise<PatientWithModules | null>;
  /** The patient of `:id` if the calling doctor follows them; otherwise answers 404 and returns null. */
  followed: (req: FastifyRequest, reply: FastifyReply) => Promise<PatientWithModules | null>;
}
