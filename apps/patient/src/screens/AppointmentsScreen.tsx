import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { Appointment, PatientAppointments, PatientWithModules } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { space } from "@hk/ui";
import { Button, Card, ListenButton, Page, phoneNotifier, SimLabel, TextField, Txt, patientUi } from "@hk/ui/native";
import { PatientApiError, type createPatientApi } from "../lib/api";

const TUNIS = "Africa/Tunis";
const SLOTS_PER_PAGE = 12;

/**
 * Appointment requests: the patient picks a free slot of their doctor's agenda (a SIMULATED fixed agenda for the
 * demo) and the practice confirms or declines. A confirmed appointment rings on the phone two hours before.
 */
export function AppointmentsScreen({ ctx, api, token, onBack }: { ctx: PatientWithModules; api: ReturnType<typeof createPatientApi>; token: string; onBack: () => void }) {
  const { locale, ageBand } = ctx.patient;
  const ui = patientUi(locale, ageBand);
  const L = (k: PatientStringKey, vars?: Record<string, string | number>) => t(locale, k, vars);
  const dateLocale = locale === "fr" ? "fr-FR" : "ar-TN-u-nu-latn";
  const when = (iso: string) =>
    new Date(iso).toLocaleString(dateLocale, { timeZone: TUNIS, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const dayOf = (iso: string) => new Date(iso).toLocaleDateString(dateLocale, { timeZone: TUNIS, weekday: "long", day: "numeric", month: "long" });
  const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { timeZone: TUNIS, hour: "2-digit", minute: "2-digit" });

  const [data, setData] = useState<PatientAppointments | null>(null);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<PatientStringKey | null>(null);

  const run = useCallback(async (f: () => Promise<PatientAppointments>, ok?: PatientStringKey) => {
    setBusy(true);
    setNotice(null);
    try {
      setData(await f());
      if (ok) setNotice(ok);
      void phoneNotifier()?.refresh().catch(() => undefined);
    } catch (e) {
      const code = e instanceof PatientApiError ? e.code : "error";
      setNotice(code === "slot-taken" ? "rdv.error.slot-taken" : code === "too-many-requests" ? "rdv.error.too-many" : "privacy.error");
      if (code === "slot-taken") setData(await api.appointments(token).catch(() => null));
    } finally {
      setBusy(false);
    }
  }, [api, token]);

  useEffect(() => void run(() => api.appointments(token)), [api, token, run]);

  const slots = data?.slots.slice(page * SLOTS_PER_PAGE, (page + 1) * SLOTS_PER_PAGE) ?? [];
  const days = [...new Set(slots.map(dayOf))];
  const active = (a: Appointment) => a.status === "requested" || a.status === "confirmed";

  return (
    <Page>
      <Button ui={ui} variant="ghost" role="link" label={`${ui.rtl ? "›" : "‹"} ${L("common.back")}`} onPress={onBack} />
      <SimLabel ui={ui} text={L("rdv.simulated")} />
      <Txt ui={ui} variant="h1">{L("rdv.title")}</Txt>
      <ListenButton
        ui={ui}
        autoPlay={false}
        lines={[L("rdv.emergency"), ...(data?.mine ?? []).map((a) => `${when(a.startsAt)}, ${L(`rdv.status.${a.status}` as PatientStringKey)}`)]}
      />
      <Txt ui={ui} tone="inkSoft">{L("rdv.emergency")}</Txt>
      {notice && <Txt ui={ui} tone={notice === "rdv.sent" ? "primary" : "danger"} accessibilityRole="alert">{L(notice)}</Txt>}

      <Txt ui={ui} variant="h2">{L("rdv.mine")}</Txt>
      {data?.mine.length === 0 && <Txt ui={ui} tone="inkSoft">{L("rdv.none")}</Txt>}
      {data?.mine.map((a) => (
        <Card key={a.id} style={{ gap: space.xs }}>
          <Txt ui={ui} variant="label">{when(a.startsAt)}</Txt>
          <Txt ui={ui} tone={a.status === "confirmed" ? "primary" : a.status === "declined" ? "warning" : "inkSoft"}>{L(`rdv.status.${a.status}` as PatientStringKey)}</Txt>
          {a.reason ? <Txt ui={ui} variant="small" tone="muted">{a.reason}</Txt> : null}
          {active(a) && <Button ui={ui} variant="secondary" label={L("rdv.cancel")} busy={busy} onPress={() => run(() => api.cancelAppointment(token, a.id))} />}
        </Card>
      ))}

      <Txt ui={ui} variant="h2">{L("rdv.pick")}</Txt>
      {days.map((d) => (
        <Card key={d} style={{ gap: space.xs }}>
          <Txt ui={ui} variant="label">{d}</Txt>
          <View style={{ flexDirection: ui.rtl ? "row-reverse" : "row", flexWrap: "wrap", gap: space.xs }}>
            {slots
              .filter((s) => dayOf(s) === d)
              .map((s) => (
                <View key={s} style={{ minWidth: 96 }}>
                  <Button ui={ui} variant={picked === s ? "primary" : "secondary"} label={timeOf(s)} onPress={() => setPicked(s)} />
                </View>
              ))}
          </View>
        </Card>
      ))}
      {data && (page + 1) * SLOTS_PER_PAGE < data.slots.length && <Button ui={ui} variant="ghost" label={L("rdv.more")} onPress={() => setPage((p) => p + 1)} />}
      {picked && (
        <Card style={{ gap: space.sm }}>
          <TextField ui={ui} label={L("rdv.reason")} value={reason} onChangeText={setReason} maxLength={200} />
          <Button
            ui={ui}
            label={L("rdv.request", { when: when(picked) })}
            busy={busy}
            onPress={() =>
              run(async () => {
                const r = await api.requestAppointment(token, picked, reason.trim());
                setPicked(null);
                setReason("");
                return r;
              }, "rdv.sent")
            }
          />
        </Card>
      )}
    </Page>
  );
}
