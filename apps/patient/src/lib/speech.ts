import * as Speech from "expo-speech";
import { setReadAloudEngine } from "@hk/voice";

/** Registers the phone's (or browser's) text-to-speech for every listen button (task K8). */
export function registerSpeech() {
  setReadAloudEngine({
    speak: (text, language, onDone) => Speech.speak(text, { language, rate: 0.9, onDone, onStopped: onDone, onError: onDone }),
    stop: () => void Speech.stop(),
  });
}
