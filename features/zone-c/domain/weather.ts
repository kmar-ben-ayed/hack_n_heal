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
}

/** One card at most: UV (lupus) and heat (diabetes) share it. Needs the doctor's switch and a med-team threshold. */
export function weatherCard(f: Forecast, modules: readonly ModuleId[], profiles: readonly DiseaseProfile[], c: WeatherFile): WeatherResponse {
  const uvLimit = modules.includes("c.uv-reminder") && profiles.includes("lupus") ? c.thresholds.uv_index_max : null;
  const diabetes = profiles.includes("diabetes-t1") || profiles.includes("diabetes-t2");
  const heatLimit = modules.includes("c.weather") && diabetes ? c.thresholds.temperature_max_c : null;
  if (uvLimit === null && heatLimit === null) return { status: "not-configured", kinds: [], advice: [] };

  const kinds: WeatherResponse["kinds"] = [];
  if (uvLimit !== null && f.uv !== null && f.uv >= uvLimit) kinds.push("uv");
  if (heatLimit !== null && f.tempMax !== null && f.tempMax >= heatLimit) kinds.push("heat");
  return { status: kinds.length ? "card" : "none", kinds, advice: kinds.flatMap((k) => c.cards[k]) };
}
