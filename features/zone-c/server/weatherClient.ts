import { z } from "zod";
import type { Governorate } from "../contracts.js";
import type { Forecast } from "../domain/weather.js";

/** Approximate position of each governorate's main town. Only this reaches Open-Meteo: nothing about the patient. */
const PLACE: Record<Governorate, readonly [lat: number, lon: number]> = {
  ariana: [36.86, 10.19],
  beja: [36.73, 9.18],
  "ben-arous": [36.75, 10.23],
  bizerte: [37.27, 9.87],
  gabes: [33.88, 10.1],
  gafsa: [34.43, 8.78],
  jendouba: [36.5, 8.78],
  kairouan: [35.68, 10.1],
  kasserine: [35.17, 8.83],
  kebili: [33.7, 8.97],
  "le-kef": [36.18, 8.71],
  mahdia: [35.5, 11.06],
  manouba: [36.81, 10.1],
  medenine: [33.35, 10.5],
  monastir: [35.78, 10.83],
  nabeul: [36.45, 10.74],
  sfax: [34.74, 10.76],
  "sidi-bouzid": [35.04, 9.48],
  siliana: [36.08, 9.37],
  sousse: [35.83, 10.64],
  tataouine: [32.93, 10.45],
  tozeur: [33.92, 8.13],
  tunis: [36.81, 10.18],
  zaghouan: [36.4, 10.14],
};

const Reply = z.object({
  daily: z.object({ uv_index_max: z.array(z.number().nullable()).min(1), temperature_2m_max: z.array(z.number().nullable()).min(1) }),
});

export type WeatherClient = (place: Governorate, day: string) => Promise<Forecast>;

/** Today's maximum UV index and temperature from Open-Meteo, fetched once per governorate and day. */
export function createWeatherClient(fetchImpl: typeof fetch = (...a) => fetch(...a)): WeatherClient {
  const cache = new Map<string, Promise<Forecast>>();
  let cachedDay = "";
  return (place, day) => {
    if (day !== cachedDay) {
      cache.clear();
      cachedDay = day;
    }
    const hit = cache.get(place);
    if (hit) return hit;
    const [lat, lon] = PLACE[place];
    const load = (async () => {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,uv_index_max&timezone=Africa%2FTunis&start_date=${day}&end_date=${day}`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`open-meteo ${res.status}`);
      const { daily } = Reply.parse(await res.json());
      return { uv: daily.uv_index_max[0] ?? null, tempMax: daily.temperature_2m_max[0] ?? null };
    })();
    cache.set(place, load);
    // A failure is not remembered: the next request tries again.
    load.catch(() => cache.delete(place));
    return load;
  };
}

/**
 * SIMULATED weather for the demo, when ZONE_C_DEMO_WEATHER is set, for example "uv=8,temp=36": every governorate
 * gets that forecast and the patient's screen says it is simulated. Unset: the real forecast is used.
 */
export function demoWeatherFromEnv(env: NodeJS.ProcessEnv = process.env): WeatherClient | undefined {
  const raw = env.ZONE_C_DEMO_WEATHER?.trim();
  if (!raw) return undefined;
  const pick = (k: string) => {
    const m = new RegExp(`${k}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)`).exec(raw);
    return m ? Number(m[1]) : null;
  };
  const forecast: Forecast = { uv: pick("uv"), tempMax: pick("temp"), simulated: true };
  return async () => forecast;
}
