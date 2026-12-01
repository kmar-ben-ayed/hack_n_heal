import type { NemotronInput } from "../contracts.js";
import type { QuestionGenerator } from "./engine.js";
import { extractJson, type ChatClient, type ChatMessage } from "./nvidia.js";

const AGE_BAND_FR = { child: "un enfant", teen: "un adolescent", adult: "un adulte", senior: "une personne âgée" } as const;
const SEX_FR = { female: "une femme", male: "un homme" } as const;

/**
 * The instructions Nemotron follows. The engine still checks every answer: these rules make good
 * output likely, the guardrails make bad output harmless.
 */
export const SYSTEM_PROMPT = `detailed thinking off
Tu aides un patient à décrire ce qu'il ressent pour que SON MÉDECIN le lise. Tu n'es pas médecin.

Ta tâche : proposer UNE seule question suivante, en français simple, qui demande un DÉTAIL sur ce que le patient vit.

Règles strictes :
- Ne jamais suggérer une cause, une maladie, une complication, un diagnostic ou une prédiction.
- Ne jamais rassurer ni conseiller (pas de "tout va bien", pas de conseil de traitement ou de dose).
- Ne jamais nommer une maladie ou une complication dans la question.
- Ne pas répéter une question déjà posée ; t'appuyer sur les réponses déjà données.
- T'inspirer des questions d'exemple de l'étudiant en médecine et t'appuyer sur un passage de la documentation fournie.
- Adapter les mots à l'âge du patient. Une question courte, qui se termine par "?".
- Si les réponses suffisent déjà pour le médecin, répondre {"done": true}.

Réponds UNIQUEMENT avec un objet JSON, sans texte autour, de cette forme :
{"done": false, "question": {"text_fr": "...?", "topic": "<topic>", "answer": <answer>, "passageId": "<id d'un passage fourni>", "exampleId": "<id d'une question d'exemple, optionnel>", "reason": "<pourquoi cette question, une phrase>"}}

topic parmi : antecedents, douleur-siege, irradiations, evolution, duree, facteurs-declenchants, intensite, signes-associes, autres.
answer parmi :
{"type": "yes-no"}
{"type": "scale", "min": 0, "max": 10}
{"type": "single", "options": [{"id": "kebab-case", "label": {"fr": "..."}}, ...]}  (2 à 12 options)
{"type": "multi", "options": [{"id": "kebab-case", "label": {"fr": "..."}}, ...]}  (2 à 12 options)
{"type": "duration"}
{"type": "number", "unit": "..."}
{"type": "body-area"}
{"type": "text"}`;

const show = (v: unknown) => (v === null ? "(sans réponse)" : Array.isArray(v) ? v.join(", ") : String(v));

/** The user message: the patient context (nothing identifying), the history, the examples and passages. */
export function buildUserPrompt(input: NemotronInput): string {
  const who = [input.sex ? SEX_FR[input.sex] : "une personne", AGE_BAND_FR[input.ageBand]].join(", ");
  const lines = [
    `Questionnaire : ${input.templateId === "symptom-report" ? "le patient signale une gêne ou un symptôme" : "suivi quotidien"}.`,
    `Patient : ${who}. Maladie(s) déclarée(s) par le médecin : ${input.profiles.join(", ")}.`,
    "",
    "Questions déjà posées et réponses :",
    ...input.history.map((h, i) => `${i + 1}. [${h.topic}] ${h.text_fr} -> ${show(h.value)}`),
    "",
    "Questions d'exemple (étudiant en médecine) :",
    ...input.examples.map((e) => `- (${e.id}) [${e.topic}] ${e.text_fr}`),
    "",
    "Documentation (cite l'id du passage utilisé) :",
    ...input.passages.map((p) => `- (${p.id}) ${p.text_fr.replace(/\s+/g, " ")}`),
  ];
  return lines.join("\n");
}

/** Nemotron as the engine's question generator. Returns the parsed JSON; the engine validates it. */
export function createNemotronGenerator(client: ChatClient): QuestionGenerator {
  return {
    model: client.model,
    async generate(input) {
      const messages: ChatMessage[] = [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(input) },
      ];
      return extractJson(await client.chat(messages, { temperature: 0.2, maxTokens: 600 }));
    },
  };
}
