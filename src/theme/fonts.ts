import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold";
import { Geist_700Bold } from "@expo-google-fonts/geist/700Bold";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";

/** Everything the root layout loads before the first screen: the families the theme names, and the icon set. */
export const appFonts = { Geist_400Regular, Geist_600SemiBold, Geist_700Bold, ...MaterialCommunityIcons.font };
