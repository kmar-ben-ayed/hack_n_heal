import { useEffect, useRef, useState } from "react";
import { readAloudEngine, readableText, speechLanguage } from "@hk/voice";
import { Button } from "./Button.js";
import type { PatientUi } from "./ui.js";

const LABELS = {
  fr: { listen: "🔊 Écouter", stop: "■ Arrêter" },
  ar: { listen: "🔊 استمع", stop: "■ أوقف" },
  "ar-TN": { listen: "🔊 اسمع", stop: "■ وقّف" },
} as const;

/**
 * Reads the screen's text aloud in the patient's language (task K8). Pass the lines as the screen shows them.
 * For seniors and children (ui.readAloudByDefault) it reads once when the screen opens; the patient can stop it.
 * Hidden when the app registered no speech engine (tests, a browser without speech).
 */
export function ListenButton({ ui, lines, autoPlay = ui.readAloudByDefault }: { ui: PatientUi; lines: readonly (string | null | undefined | false)[]; autoPlay?: boolean }) {
  const engine = readAloudEngine();
  const [speaking, setSpeaking] = useState(false);
  const text = readableText(lines);
  const played = useRef(false);

  const start = () => {
    if (!engine || !text) return;
    engine.stop();
    setSpeaking(true);
    engine.speak(text, speechLanguage(ui.locale), () => setSpeaking(false));
  };
  const stop = () => {
    engine?.stop();
    setSpeaking(false);
  };

  useEffect(() => {
    if (autoPlay && !played.current && text) {
      played.current = true;
      start();
    }
  }, [autoPlay, text]);
  // Leaving the screen stops the voice.
  useEffect(() => () => engine?.stop(), [engine]);

  if (!engine || !text) return null;
  const l = LABELS[ui.locale];
  return <Button ui={ui} variant="secondary" label={speaking ? l.stop : l.listen} onPress={speaking ? stop : start} />;
}
