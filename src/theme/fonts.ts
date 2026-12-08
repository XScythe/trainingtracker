import { BarlowCondensed_700Bold } from "@expo-google-fonts/barlow-condensed/700Bold";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";

/** Everything the root layout loads before the first screen: the families the theme names, and the icon set. */
export const appFonts = { BarlowCondensed_700Bold, Inter_400Regular, Inter_600SemiBold, ...MaterialCommunityIcons.font };
