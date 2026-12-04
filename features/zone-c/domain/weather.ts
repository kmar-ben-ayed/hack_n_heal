import { z } from "zod";
import type { DiseaseProfile, ModuleId } from "@hk/contracts";
import { LocalText, type WeatherResponse } from "../contracts.js";

/** data/clinical/nutrition/weather.yaml. A null threshold means the med team has not set it: no card. */
export const WeatherFile = z.object({
  thresholds: z.object({ uv_index_max: z.number().nullable(), temperature_max_c: z.number().nullable() }),
  cards: z.object({ uv: z.array(LocalText), heat: z.array(LocalText) }),
});
export type WeatherFile = z.infer<typeof WeatherFile>;

export interface Forecast {
  uv: number | null;
  tempMax: number | null;
  /** A fixed demo forecast, not the real weather. */
  simulated?: boolean;
}

/** This patient's thresholds set by the doctor; null = the med team's value from weather.yaml. */
export interface DoctorThresholds {
  uvIndexMax: number | null;
  heatMaxC: number | null;
}

/**
 * One card at most: UV (lupus) and heat (diabetes) share it. Needs the doctor's switch and a threshold, set by the
 * doctor for this patient or by the med team. The app never picks a threshold itself.
 */
export function weatherCard(
  f: Forecast,
  modules: readonly ModuleId[],
  profiles: readonly DiseaseProfile[],
  c: WeatherFile,
  doctor: DoctorThresholds = { uvIndexMax: null, heatMaxC: null },
): WeatherResponse {
  const uvLimit = modules.includes("c.uv-reminder") && profiles.includes("lupus") ? (doctor.uvIndexMax ?? c.thresholds.uv_index_max) : null;
  const diabetes = profiles.includes("diabetes-t1") || profiles.includes("diabetes-t2");
  const heatLimit = modules.includes("c.weather") && diabetes ? (doctor.heatMaxC ?? c.thresholds.temperature_max_c) : null;
  if (uvLimit === null && heatLimit === null) return { status: "not-configured", kinds: [], advice: [] };

  const kinds: WeatherResponse["kinds"] = [];
  if (uvLimit !== null && f.uv !== null && f.uv >= uvLimit) kinds.push("uv");
  if (heatLimit !== null && f.tempMax !== null && f.tempMax >= heatLimit) kinds.push("heat");
  return { status: kinds.length ? "card" : "none", kinds, advice: kinds.flatMap((k) => c.cards[k]) };
}
