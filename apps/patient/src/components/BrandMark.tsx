import { StyleSheet, View } from "react-native";
import { color } from "@hk/ui";

/** The product mark (two overlapping rings: the patient's days and the doctor's view), drawn with Views. */
export function BrandMark({ size = 48 }: { size?: number }) {
  const r = size * 0.42;
  const ring = { width: r, height: r, borderRadius: r / 2, borderWidth: Math.max(2, size / 16), borderColor: color.onPrimary };
  return (
    <View accessible={false} style={[styles.box, { width: size, height: size, borderRadius: size * 0.28 }]}>
      <View style={[ring, { marginRight: -r * 0.36 }]} />
      <View style={[ring, { backgroundColor: "transparent" }]} />
      <View style={[styles.dot, { width: r * 0.3, height: r * 0.62, borderRadius: r * 0.3, left: size / 2 - r * 0.15, top: size / 2 - r * 0.31 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: color.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", alignSelf: "center" },
  dot: { position: "absolute", backgroundColor: color.accent },
});
