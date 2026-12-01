// Adapters for read-aloud (text-to-speech) and dictation (speech-to-text) in ar, fr and Darija.
export interface VoiceAdapter {
  speak(text: string, locale: string): Promise<void>;
  transcribe(audio: ArrayBuffer, locale: string): Promise<string>;
}
