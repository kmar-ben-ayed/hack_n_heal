import type { AgeBand } from "@hk/contracts";
import type { Settings } from "../contracts.js";

/** Children and teens see no calories, carbs or other amounts unless their doctor allows it. */
export const numbersVisible = (age: AgeBand, s: Pick<Settings, "showNumbersToMinor">) => age === "adult" || age === "senior" || s.showNumbersToMinor;
