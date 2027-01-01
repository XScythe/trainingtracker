/** Dev-build warnings that a dependency raises and nothing here can fix. `index.ts` imports this before the app. */
import { LogBox } from "react-native";

// react-native-css-interop reads ImageBackground when it loads, which React Native deprecates, used or not:
// https://github.com/nativewind/nativewind/issues/1881
// Remove this once a release of it no longer does; `tests/startup-warnings.test.tsx` then fails.
// The whole message, so that only this warning is hidden. The Metro terminal still prints it.
LogBox.ignoreLogs([
  "ImageBackground is deprecated and will be removed in a future release. Use a View with an absolutely positioned Image instead. See https://reactnative.dev/docs/imagebackground",
]);
