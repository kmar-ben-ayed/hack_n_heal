import { describe, expect, it } from "vitest";
import { evaluate } from "@hk/safety";
import type { PatientId } from "@hk/contracts";
import type { QuestionnaireResponse } from "../contracts.js";
import { CRISIS_RULE, crisisCandidate, crisisInResponse, findCrisisPhrase } from "../safety/crisis.js";

describe("crisis wording", () => {
  it.each([
    "JE VEUX MOURIR",
    "j’ai envie de mourir depuis hier",
    "Je pense à me suicider.",
    "je vais me tuer",
    "أريد أن أموت",
    "أُرِيدُ أَنْ أَمُوت",
    "نحب نموت",
    "ما عادش نحب نعيش",
    "n7eb nmout",
    "Nheb   nmout ya3tik",
  ])("catches %s", (text) => {
    expect(findCrisisPhrase(text)).not.toBeNull();
  });

  it.each(["Je dors mal depuis lundi.", "J'ai peur de la piqûre", "mourir de rire", "Le suicideur", "fatigue 8/10", "chay", ""])("leaves alone %s", (text) => {
    // "mourir de rire" is not in the list; whole words only.
    expect(findCrisisPhrase(text)).toBeNull();
  });

  it("finds the crisis note in a submission, wherever it is", () => {
    const r = {
      templateId: "symptom-report",
      items: [
        { question: { id: "intensite", answer: { type: "scale" } }, value: 6 },
        { question: { id: "autres", answer: { type: "text" } }, value: "JE VEUX MOURIR" },
      ],
    } as unknown as QuestionnaireResponse;
    expect(crisisInResponse(r)).toEqual([{ questionId: "autres", text: "JE VEUX MOURIR", phrase: "je veux mourir" }]);
  });

  it("core/safety turns it into level 3: 190, doctor and caregiver notified", () => {
    const d = evaluate(crisisCandidate("11111111-1111-4111-8111-111111111111" as PatientId, "00000000-0000-4000-8000-000000000001"), CRISIS_RULE);
    expect(d).toEqual({ level: 3, messageKey: "safety.emergency-call-190", notifyDoctor: true, notifyCaregiver: true });
  });
});
