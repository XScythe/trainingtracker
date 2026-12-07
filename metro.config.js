const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const config = getDefaultConfig(__dirname);
config.resolver.sourceExts.push("sql");

// A 16 dp rem, so Tailwind's spacing step is 4 dp (the style guide's grid); NativeWind's default rem is 14.
module.exports = withNativeWind(config, { input: "./global.css", inlineRem: 16 });
