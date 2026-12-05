import { Platform, View, type ViewStyle } from "react-native";

export type IconName = "home" | "pulse" | "capsule" | "leaf" | "user" | "back" | "next" | "globe" | "calendar" | "list" | "help" | "logout" | "check" | "chat" | "close" | "clock" | "question" | "plus";

/**
 * Line icons drawn with plain Views, so both apps need no icon or SVG package. 2 px strokes in one
 * colour, sized on a 20 px box. Always pair them with a visible or accessible label (DESIGN.md).
 */
export function Icon({ name: asked, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  // On a right-to-left web page the browser mirrors the strokes' left and right offsets, which turns the
  // arrows around. Callers pick "back" or "next" for the direction they want to see, so swap them back.
  const name = asked === "back" || asked === "next" ? (mirroredPage() ? (asked === "back" ? "next" : "back") : asked) : asked;
  const k = size / 20;
  const s = (n: number) => Math.round(n * k * 10) / 10;
  const w = Math.max(1.5, s(2));
  const box: ViewStyle = { width: size, height: size, alignItems: "center", justifyContent: "center" };
  const abs = (st: ViewStyle): ViewStyle => ({ position: "absolute", ...st });

  switch (name) {
    case "home":
      return (
        <View style={box}>
          {/* roof: two strokes meeting at the top */}
          <View style={abs({ top: s(5.5), left: s(1.6), width: s(10), height: w, borderRadius: w, backgroundColor: color, transform: [{ rotate: "-38deg" }] })} />
          <View style={abs({ top: s(5.5), right: s(1.6), width: s(10), height: w, borderRadius: w, backgroundColor: color, transform: [{ rotate: "38deg" }] })} />
          {/* walls and a door */}
          <View style={abs({ bottom: s(2), width: s(12), height: s(9), borderWidth: w, borderTopWidth: 0, borderColor: color, borderBottomLeftRadius: s(2), borderBottomRightRadius: s(2) })} />
          <View style={abs({ bottom: s(2), width: s(3.5), height: s(4.5), borderTopLeftRadius: s(1.5), borderTopRightRadius: s(1.5), backgroundColor: color })} />
        </View>
      );
    case "pulse":
      return (
        <View style={[box, { flexDirection: "row", alignItems: "flex-end", gap: s(2.5), paddingBottom: s(3) }]}>
          {[7, 13, 9, 15].map((h, i) => (
            <View key={i} style={{ width: w, height: s(h), borderRadius: w, backgroundColor: color }} />
          ))}
        </View>
      );
    case "capsule":
      return (
        <View style={box}>
          <View style={{ width: s(17), height: s(8), borderRadius: s(4), borderWidth: w, borderColor: color, overflow: "hidden", flexDirection: "row", transform: [{ rotate: "-40deg" }] }}>
            <View style={{ flex: 1, backgroundColor: color }} />
            <View style={{ flex: 1 }} />
          </View>
        </View>
      );
    case "leaf":
      return (
        <View style={box}>
          <View style={{ width: s(13), height: s(13), borderWidth: w, borderColor: color, borderTopLeftRadius: s(13), borderBottomRightRadius: s(13), transform: [{ rotate: "0deg" }] }} />
          <View style={abs({ width: w, height: s(10), backgroundColor: color, transform: [{ rotate: "-45deg" }] })} />
        </View>
      );
    case "user":
      return (
        <View style={[box, { justifyContent: "flex-end", paddingBottom: s(2) }]}>
          <View style={abs({ top: s(2), width: s(8), height: s(8), borderRadius: s(4), borderWidth: w, borderColor: color })} />
          <View style={{ width: s(14), height: s(6), borderTopLeftRadius: s(7), borderTopRightRadius: s(7), borderWidth: w, borderBottomWidth: 0, borderColor: color }} />
        </View>
      );
    case "back":
    case "next":
      return (
        <View style={box}>
          <View
            style={{
              width: s(9),
              height: s(9),
              borderLeftWidth: w,
              borderBottomWidth: w,
              borderColor: color,
              marginLeft: name === "back" ? s(4) : -s(4),
              transform: [{ rotate: name === "back" ? "45deg" : "-135deg" }],
            }}
          />
        </View>
      );
    case "globe":
      return (
        <View style={box}>
          <View style={{ width: s(16), height: s(16), borderRadius: s(8), borderWidth: w, borderColor: color }} />
          <View style={abs({ width: s(7), height: s(16), borderRadius: s(8), borderWidth: w, borderColor: color })} />
          <View style={abs({ width: s(16), height: w, backgroundColor: color })} />
        </View>
      );
    case "calendar":
      return (
        <View style={box}>
          <View style={{ width: s(16), height: s(15), marginTop: s(2), borderRadius: s(3), borderWidth: w, borderTopWidth: s(4), borderColor: color }} />
          <View style={abs({ top: s(1), left: s(6), width: w, height: s(4), backgroundColor: color })} />
          <View style={abs({ top: s(1), right: s(6), width: w, height: s(4), backgroundColor: color })} />
        </View>
      );
    case "list":
      return (
        <View style={[box, { gap: s(3) }]}>
          {[14, 14, 9].map((l, i) => (
            <View key={i} style={{ width: s(l), height: w, borderRadius: w, backgroundColor: color, alignSelf: "flex-start", marginLeft: s(3) }} />
          ))}
        </View>
      );
    case "help":
      return (
        <View style={box}>
          <View style={{ width: s(16), height: s(16), borderRadius: s(8), borderWidth: w, borderColor: color }} />
          <View style={abs({ width: w, height: s(5), top: s(5.5), backgroundColor: color, borderRadius: w })} />
          <View style={abs({ width: w, height: w, bottom: s(5), backgroundColor: color, borderRadius: w })} />
        </View>
      );
    case "check":
      return (
        <View style={box}>
          <View style={{ width: s(6), height: s(11), marginTop: -s(3), borderRightWidth: w, borderBottomWidth: w, borderColor: color, transform: [{ rotate: "45deg" }] }} />
        </View>
      );
    case "close":
      return (
        <View style={box}>
          <View style={abs({ width: s(14), height: w, borderRadius: w, backgroundColor: color, transform: [{ rotate: "45deg" }] })} />
          <View style={abs({ width: s(14), height: w, borderRadius: w, backgroundColor: color, transform: [{ rotate: "-45deg" }] })} />
        </View>
      );
    case "plus":
      return (
        <View style={box}>
          <View style={abs({ width: s(14), height: w, borderRadius: w, backgroundColor: color })} />
          <View style={abs({ width: w, height: s(14), borderRadius: w, backgroundColor: color })} />
        </View>
      );
    case "clock":
      return (
        <View style={box}>
          <View style={{ width: s(16), height: s(16), borderRadius: s(8), borderWidth: w, borderColor: color }} />
          <View style={abs({ top: s(5), left: s(10) - w / 2, width: w, height: s(5.5), borderRadius: w, backgroundColor: color })} />
          <View style={abs({ top: s(10) - w / 2, left: s(10) - w / 2, width: s(4), height: w, borderRadius: w, backgroundColor: color })} />
        </View>
      );
    case "question":
      return (
        <View style={box}>
          <View style={abs({ top: s(2.5), width: s(9), height: s(9), borderRadius: s(4.5), borderWidth: w, borderColor: color, borderLeftColor: "transparent", borderBottomColor: "transparent", transform: [{ rotate: "-45deg" }] })} />
          <View style={abs({ top: s(10), width: w, height: s(3.5), borderRadius: w, backgroundColor: color })} />
          <View style={abs({ top: s(15), width: w * 1.3, height: w * 1.3, borderRadius: w, backgroundColor: color })} />
        </View>
      );
    case "chat":
      return (
        <View style={box}>
          <View style={{ width: s(16), height: s(12), marginTop: -s(2), borderRadius: s(4), borderWidth: w, borderColor: color }} />
          <View style={abs({ bottom: s(2.5), left: s(5), width: s(5), height: s(5), borderLeftWidth: w, borderBottomWidth: w, borderColor: color, backgroundColor: "transparent", transform: [{ skewY: "-20deg" }] })} />
        </View>
      );
    case "logout":
      return (
        <View style={box}>
          <View style={abs({ left: s(2), width: s(9), height: s(15), borderWidth: w, borderRightWidth: 0, borderColor: color, borderTopLeftRadius: s(2), borderBottomLeftRadius: s(2) })} />
          <View style={abs({ left: s(7), width: s(10), height: w, backgroundColor: color })} />
          <View style={abs({ right: s(3), width: s(6), height: s(6), borderTopWidth: w, borderRightWidth: w, borderColor: color, transform: [{ rotate: "45deg" }] })} />
        </View>
      );
  }
}

/** True on the web when the page is laid out right to left (Arabic), where left and right offsets are mirrored. */
function mirroredPage(): boolean {
  return Platform.OS === "web" && typeof document !== "undefined" && document.documentElement.dir === "rtl";
}
