import { z } from "zod";

/**
 * Appointment requests (rendez-vous). The patient picks a free slot of their own doctor's agenda and the doctor
 * confirms or declines. For the demo the agenda is a SIMULATED fixed week (Monday to Friday, 9:00-12:00 and
 * 14:00-17:00, every 30 minutes), not the doctor's real calendar, and no SMS is sent.
 */
export const APPOINTMENT_STATUSES = ["requested", "confirmed", "declined", "cancelled"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export interface Appointment {
  id: string;
  startsAt: string;
  status: AppointmentStatus;
  reason: string | null;
  createdAt: string;
}

/** The doctor's view adds who asked. */
export interface DoctorAppointment extends Appointment {
  patientId: string;
  patientName: string;
}

export interface PatientAppointments {
  /** Free 30-minute slots of the next 10 working days (simulated agenda). */
  slots: string[];
  mine: Appointment[];
  simulated: true;
}

export const RequestAppointment = z.object({
  startsAt: z.string().datetime(),
  reason: z.string().trim().max(200).optional(),
});
export type RequestAppointment = z.infer<typeof RequestAppointment>;

export const DecideAppointment = z.object({ decision: z.enum(["confirmed", "declined"]) });
