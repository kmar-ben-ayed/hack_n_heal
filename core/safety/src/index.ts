import type { AlertCandidate, AlertDecision, EscalationLevel, ThresholdRule } from "@hk/contracts";

export type { ThresholdRule };

const MESSAGE: Record<EscalationLevel, string> = {
  0: "safety.recorded",
  1: "safety.added-to-summary",
  2: "safety.contact-doctor-today",
  3: "safety.emergency-call-190",
};

/** Levels can only go up, never down. */
export function escalate(current: EscalationLevel, next: EscalationLevel): EscalationLevel {
  return (current >= next ? current : next) as EscalationLevel;
}

export function evaluate(candidate: AlertCandidate, rule: ThresholdRule): AlertDecision {
  if (candidate.ruleId !== rule.id || candidate.observation.metric !== rule.metric) {
    throw new Error(`Rule ${rule.id} does not apply to ${candidate.observation.metric}`);
  }
  const value = candidate.observation.value;
  let level: EscalationLevel = 0;
  if (value === null) {
    level = escalate(level, rule.levelIfMissing);
  } else {
    for (const band of rule.bands) {
      const hit =
        (band.above === undefined || value > band.above) && (band.below === undefined || value < band.below);
      if (hit) level = escalate(level, band.level);
    }
  }
  return {
    level,
    messageKey: MESSAGE[level],
    notifyDoctor: level >= 2,
    notifyCaregiver: level >= 3,
  };
}
