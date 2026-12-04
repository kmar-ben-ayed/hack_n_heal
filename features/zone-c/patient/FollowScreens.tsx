import { useState } from "react";
import { type PatientScreenProps } from "@hk/ui";
import type { HygieneResponse } from "../contracts.js";
import { pick } from "../i18n/index.js";
import { ErrorCard, TickRow, useLoad, useUi, ZonePage } from "./parts.js";

export function HygieneScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { data, failed, reload } = useLoad<HygieneResponse>(api, "/zone-c/hygiene");
  const [error, setError] = useState(false);
  const tick = (itemId: string, done: boolean) => {
    setError(false);
    api.post("/zone-c/hygiene", { itemId, day: data!.day, done }).then(reload, () => setError(true));
  };
  return (
    <ZonePage ctx={ctx} title="c.hygiene.title" ready={!!data} failed={failed} onRetry={reload}>
      {data?.items.map((i) => <TickRow key={i.id} ui={ui} label={pick(i.name, ui.locale)} done={i.done} onPress={() => tick(i.id, !i.done)} />)}
      {error && <ErrorCard ui={ui} />}
    </ZonePage>
  );
}
