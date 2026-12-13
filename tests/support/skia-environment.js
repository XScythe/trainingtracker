// The environment of a suite that draws on Skia's CanvasKit: jest-expo's own, plus the CanvasKit that Skia's jestEnv.js starts.
// It extends jest-expo's rather than Skia's, which is built on the bare Node environment and so lacks jest-expo's guard against
// Jest reading Expo's lazy globals as it resets modules.
import CanvasKitInit from "canvaskit-wasm/bin/full/canvaskit";
import NativeEnvironment from "jest-expo/src/preset/nativeEnvironment";

/** @public Loaded by Jest, through a suite's @jest-environment docblock. */
export default class SkiaEnvironment extends NativeEnvironment {
  async setup() {
    await super.setup();
    this.global.CanvasKit = await CanvasKitInit({});
  }
}
