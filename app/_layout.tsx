import "../global.css";
import { useMigrations } from "drizzle-orm/expo-sqlite/migrator";
import { Stack } from "expo-router";
import { useEffect, useMemo } from "react";
import { Text, View } from "react-native";
import migrations from "../drizzle/migrations";
import { AppDataProvider } from "../src/components/AppDataProvider";
import { GymProfileGate } from "../src/components/GymProfileGate";
import { UnitsGate } from "../src/components/UnitsGate";
import { createAppDataApi } from "../src/data/api";
import { exerciseImages } from "../src/data/exerciseImages";
import { openAppDatabase } from "../src/data/client";
import { configureRestNotifications } from "../src/notifications/rest-notification";

/** @public Consumed by expo-router. */
export default function RootLayout() {
  const db = useMemo(() => openAppDatabase(), []);
  useEffect(() => {
    void configureRestNotifications();
  }, []);
  const { success, error } = useMigrations(db, migrations);
  const api = useMemo(() => createAppDataApi(db, undefined, exerciseImages), [db]);

  if (error) {
    return (
      <View className="flex-1 items-center justify-center p-6">
        <Text>Could not update the database: {error.message}</Text>
      </View>
    );
  }
  if (!success) return null;

  return (
    <AppDataProvider api={api}>
      <UnitsGate>
        <GymProfileGate>
          <Stack />
        </GymProfileGate>
      </UnitsGate>
    </AppDataProvider>
  );
}
