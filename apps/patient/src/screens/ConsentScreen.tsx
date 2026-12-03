import { useState } from "react";
import { View } from "react-native";
import type { PatientWithModules } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { space } from "@hk/ui";
import { Button, Card, Page, Txt, patientUi } from "@hk/ui/native";

const POINTS: PatientStringKey[] = ["consent.point.doctor", "consent.point.log", "consent.point.caregiver", "consent.point.law"];

/**
 * Task K6: shown right after activation (and after login while not accepted), before home.
 * The patient cannot reach home without accepting. Text version: CONSENT_VERSION in core contracts.
 */
export function ConsentScreen({ ctx, version, onAccept }: { ctx: PatientWithModules; version: string; onAccept: (version: string) => Promise<void> }) {
  const { locale, ageBand } = ctx.patient;
  const ui = patientUi(locale, ageBand);
  const L = (k: PatientStringKey) => t(locale, k);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function accept() {
    setBusy(true);
    setError(false);
    try {
      await onAccept(version);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <Txt ui={ui} variant="h1">{L("consent.title")}</Txt>
      <Txt ui={ui} tone="inkSoft">{L("consent.intro")}</Txt>
      <Card style={{ gap: space.md }}>
        {POINTS.map((k) => (
          <Txt key={k} ui={ui}>{`• ${L(k)}`}</Txt>
        ))}
        {ageBand === "child" && <Txt ui={ui} variant="label">{L("consent.child")}</Txt>}
      </Card>
      {error && <Txt ui={ui} tone="danger">{L("consent.error")}</Txt>}
      <View style={{ marginTop: space.sm }}>
        <Button ui={ui} label={L("consent.accept")} onPress={accept} busy={busy} />
      </View>
    </Page>
  );
}
