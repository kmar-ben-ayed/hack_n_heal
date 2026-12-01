/** Fictitious rows for tests only. */
export const DEV_TEST_DOCTOR = { id: "d0c70000-0000-4000-8000-000000000001", displayName: "Dr Fictif" };
export const DEV_TEST_PATIENTS = [
  { id: "11111111-1111-4111-8111-111111111111", doctorId: DEV_TEST_DOCTOR.id, displayName: "Patient test 1", ageBand: "adult", locale: "fr", profiles: ["diabetes-t2"], simulated: true },
  { id: "22222222-2222-4222-8222-222222222222", doctorId: DEV_TEST_DOCTOR.id, displayName: "Patient test 2", ageBand: "senior", locale: "ar-TN", profiles: ["lupus", "corticotherapy"], simulated: true },
];
