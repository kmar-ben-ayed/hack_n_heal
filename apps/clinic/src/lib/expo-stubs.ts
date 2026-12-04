/**
 * Stand-ins for Expo packages in the clinic build. The zone manifests also carry the patient app's screens,
 * and zone B's screens import expo-gl (the 3D injection body) and expo-image-picker (the prescription photo).
 * Those packages ship code Next.js cannot parse (JSX, TypeScript in expo-modules-core). The clinic never
 * renders patient screens: it only needs the imports to load, so nothing here is ever called.
 */
export const GLView = () => null;
export type ExpoWebGLRenderingContext = WebGL2RenderingContext & { endFrameEXP(): void };

const unavailable = async (): Promise<never> => {
  throw new Error("Not available in the clinic app");
};
export type ImagePickerOptions = Record<string, unknown>;
export const requestCameraPermissionsAsync = unavailable;
export const launchCameraAsync = unavailable;
export const launchImageLibraryAsync = unavailable;
