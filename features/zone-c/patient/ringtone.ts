import { Vibration } from "react-native";

/** Ring, ring, higher ring; then a pause. Repeats until stopped. */
const PATTERN = [
  { at: 0, hz: 880 },
  { at: 0.3, hz: 880 },
  { at: 0.6, hz: 1175 },
];
const EVERY_MS = 1500;
const OFF_KEY = "hk.zone-c.alarms-off";

/**
 * Starts the alarm: a ringtone made on the device (no sound file) and vibration, until the returned
 * function is called. The sound plays where the device can make it (web browsers); the vibration
 * where the device can vibrate.
 */
export function startRingtone(): () => void {
  Vibration.vibrate([0, 700, 500, 700, 500, 700, 500, 700, 500, 700], false);
  const Audio = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Audio) return () => Vibration.cancel();
  const ctx = new Audio();
  const ring = () => {
    const t = ctx.currentTime;
    for (const { at, hz } of PATTERN) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, t + at);
      gain.gain.exponentialRampToValueAtTime(0.35, t + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + at);
      osc.stop(t + at + 0.3);
    }
  };
  void ctx.resume().then(ring, ring);
  const timer = setInterval(ring, EVERY_MS);
  return () => {
    clearInterval(timer);
    Vibration.cancel();
    void ctx.close();
  };
}

/** The alarms the patient switched off on this device. Kept on the device only: the doctor's list does not change. */
export function loadSwitchedOff(): Set<string> {
  try {
    return new Set(JSON.parse(globalThis.localStorage?.getItem(OFF_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
export function saveSwitchedOff(ids: Set<string>) {
  try {
    globalThis.localStorage?.setItem(OFF_KEY, JSON.stringify([...ids]));
  } catch {
    // Private browsing or no storage: the switch still works until the app is closed.
  }
}
