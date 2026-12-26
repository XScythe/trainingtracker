import "../global.css";
import { useMigrations } from "drizzle-orm/expo-sqlite/migrator";
import { useFonts } from "expo-font";
import { DarkTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo } from "react";
import { Text, View } from "react-native";
import migrations from "../drizzle/migrations";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { installErrorCapture } from "../src/components/errorLog";
import { GoalProfileGate } from "../src/components/GoalProfileGate";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { ReportableView } from "../src/components/ReportableView";
import { glassStack } from "../src/components/navigation";
import { startSessionNotifier } from "../src/components/session/sessionNotifier";
import { UnitsGate } from "../src/components/UnitsGate";
import { startReminder } from "../src/components/workoutReminder";
import { createAppDataApi } from "../src/data/api";
import { exerciseImages } from "../src/data/exerciseImages";
import { openAppDatabase } from "../src/data/client";
import { colors } from "../src/theme";
import { appFonts } from "../src/theme/fonts";

// Before anything else can fail, so that a bug report can list what did.
installErrorCapture();

// The splash screen stays up until the first screen can be drawn in its fonts.
SplashScreen.preventAutoHideAsync().catch(() => {});

const navigationTheme = {
  ...DarkTheme,
  colors: {
    // The header's back arrow and actions; accent is kept for each screen's primary action.
    primary: colors.text,
    background: colors.bg,
    card: colors.bg,
    text: colors.text,
    border: colors.border,
    notification: colors.danger,
  },
};

/** @public Consumed by expo-router. */
export default function RootLayout() {
  const db = useMemo(() => openAppDatabase(), []);
  const { success, error } = useMigrations(db, migrations);
  const api = useMemo(() => createAppDataApi(db, undefined, exerciseImages), [db]);
  const [fontsLoaded, fontError] = useFonts(appFonts);
  // A font that fails to load leaves the system font in its place; it must not keep the app shut.
  const ready = Boolean(error) || (success && (fontsLoaded || Boolean(fontError)));

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  // Only over a database that is up to date: what was done in the notification while the app was gone is read here.
  useEffect(() => (success ? startSessionNotifier(api) : undefined), [success, api]);
  useEffect(() => (success ? startReminder(api) : undefined), [success, api]);

  if (!ready) return null;
  if (error) {
    return (
      <AppDataProvider api={api}>
        <ReportableView source={["database-update-failed"]}>
          <View className="flex-1 items-center justify-center bg-bg p-6">
            <Text className="font-body text-body text-text">Could not update the database: {error.message}</Text>
          </View>
        </ReportableView>
      </AppDataProvider>
    );
  }

  return (
    <ThemeProvider value={navigationTheme}>
      {/* expo-status-bar's `style` is "light" | "dark", not a style object. */}
      {/* oxlint-disable-next-line react/style-prop-object */}
      <StatusBar style="light" />
      <AppDataProvider api={api}>
        <UnitsGate>
          <GoalProfileGate>
            <GymProfileGate>
              <Stack {...glassStack}>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="report-bug" options={{ title: "Report a bug" }} />
              </Stack>
            </GymProfileGate>
          </GoalProfileGate>
        </UnitsGate>
      </AppDataProvider>
    </ThemeProvider>
  );
}
