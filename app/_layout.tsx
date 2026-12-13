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
import { ReportBugMenu } from "../src/components/ReportBugMenu";
import { UnitsGate } from "../src/components/UnitsGate";
import { createAppDataApi } from "../src/data/api";
import { exerciseImages } from "../src/data/exerciseImages";
import { openAppDatabase } from "../src/data/client";
import { configureRestNotifications } from "../src/notifications/rest-notification";
import { colors, fonts, TITLE_SIZE } from "../src/theme";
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
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    notification: colors.danger,
  },
};

const reportBugMenu = () => <ReportBugMenu />;
// The report is not reported from itself.
const reportBugOptions = { title: "Report a bug", headerRight: () => null };

/** @public Consumed by expo-router. */
export default function RootLayout() {
  const db = useMemo(() => openAppDatabase(), []);
  useEffect(() => {
    void configureRestNotifications();
  }, []);
  const { success, error } = useMigrations(db, migrations);
  const api = useMemo(() => createAppDataApi(db, undefined, exerciseImages), [db]);
  const [fontsLoaded, fontError] = useFonts(appFonts);
  // A font that fails to load leaves the system font in its place; it must not keep the app shut.
  const ready = Boolean(error) || (success && (fontsLoaded || Boolean(fontError)));

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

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
              <Stack
                screenOptions={{
                  headerTitleStyle: { fontFamily: fonts.display, fontSize: TITLE_SIZE },
                  headerRight: reportBugMenu,
                }}
              >
                <Stack.Screen name="report-bug" options={reportBugOptions} />
              </Stack>
            </GymProfileGate>
          </GoalProfileGate>
        </UnitsGate>
      </AppDataProvider>
    </ThemeProvider>
  );
}
