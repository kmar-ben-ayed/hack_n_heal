# Safety rules (med student review required)

Default threshold rules and the fixed wording for each escalation level live here as YAML.
Every file needs `source`, `status` and `reviewed_by`. Doctors override thresholds per patient
in the clinic app; these are demo defaults only and are never presented as medical advice.

Escalation ladder (from the ideation PDF):

| Level | Meaning | What the patient sees |
| --- | --- | --- |
| 0 | Normal | Recorded |
| 1 | To note | Added to the doctor's summary |
| 2 | Care team today | "Contact your doctor today" + alert to the doctor |
| 3 | Emergency | "Call 190 (SAMU) now" + caregiver alerted |

A level can go up, never down. Missing information goes up a level.
