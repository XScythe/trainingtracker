import { useState } from "react";
import { Text } from "react-native";
import { BackupError, parseBackup, serializeBackup, type Backup } from "../domain/backup";
import { setLogsCsv } from "../domain/set-log-csv";
import { useAppData } from "./AppDataProvider";
import { devicePhotoFiles, readChosenFile, saveToChosenFile } from "./backupFiles";
import { formatDate } from "./sessionFormat";
import { sessionStoreOf } from "./session/sessionStore";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

/** Today in the phone's time zone, as 2026-03-02, for a file name. */
const today = () => {
  const now = new Date(Date.now());
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
};

/** Export a Backup, restore one after asking, and export every Set Log as CSV. */
export function BackupScreen() {
  const api = useAppData();
  /** The Backup picked to restore, while the user is asked whether to. */
  const [picked, setPicked] = useState<Backup | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  /** Runs one action at a time, since Android shows one picker at a time, and says how it went. */
  const run = (failure: string, action: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    action()
      .then((done) => done !== null && setMessage({ text: done, failed: false }))
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        setMessage({ text: error instanceof BackupError ? reason : `${failure}: ${reason}`, failed: true });
      })
      .finally(() => setBusy(false));
  };

  const exportBackup = () =>
    run("Could not save the Backup", async () => {
      const backup = serializeBackup(await api.createBackup(devicePhotoFiles));
      return (await saveToChosenFile(`trainingtracker-backup-${today()}.json`, "application/json", backup)) ? "Backup saved." : null;
    });

  const pickBackup = () =>
    run("Could not read the file", async () => {
      const text = await readChosenFile();
      if (text !== null) setPicked(parseBackup(text));
      return null;
    });

  const restore = (backup: Backup) => {
    setPicked(null);
    run("Could not restore the Backup", async () => {
      await api.restoreBackup(backup, devicePhotoFiles);
      // What was typed, and the notification, belong to a Session that has just been replaced.
      sessionStoreOf(api).closed();
      return "Backup restored.";
    });
  };

  const exportCsv = () =>
    run("Could not save the CSV", async () => {
      const unfinished = api.getUnfinishedSession();
      const sessions = [...api.listSessions(), ...(unfinished ? [unfinished] : [])];
      // The byte order mark tells a spreadsheet the file is UTF-8.
      const csv = `﻿${setLogsCsv(sessions, api.getWeightUnit() ?? "kg")}`;
      return (await saveToChosenFile(`trainingtracker-set-logs-${today()}.csv`, "text/csv", csv)) ? "CSV saved." : null;
    });

  const sessionCount = picked?.tables.sessions.length ?? 0;

  return (
    <Screen
      // While asking about a restore, the only actions are its answers.
      footer={!picked && <Button variant="primary" size="large" label="Export Backup" disabled={busy} onPress={exportBackup} />}
    >
      {message && (
        <Card>
          <Text testID="backup-message" className={`font-body text-body ${message.failed ? "text-danger" : "text-text"}`}>
            {message.text}
          </Text>
        </Card>
      )}
      <Card>
        <SectionHeader title="Backup" />
        <Text className="font-body text-body text-text-muted">
          A Backup is one file with all your data. Save it somewhere safe, such as Drive.
        </Text>
      </Card>
      <Card>
        <SectionHeader title="Restore" />
        {picked ? (
          <>
            <Text testID="restore-warning" className="font-body text-body text-danger">
              {`Replace all data with the Backup made on ${formatDate(picked.exportedAt)}? It holds ${sessionCount} ${
                sessionCount === 1 ? "Session" : "Sessions"
              }. Everything now in TrainingTracker is deleted. This cannot be undone.`}
            </Text>
            <Button variant="danger" label="Replace all data" onPress={() => restore(picked)} />
            <Button label="Keep my data" onPress={() => setPicked(null)} />
          </>
        ) : (
          <>
            <Text className="font-body text-body text-text-muted">
              Restoring replaces everything in TrainingTracker with what the Backup holds.
            </Text>
            <Button label="Restore a Backup" disabled={busy} onPress={pickBackup} />
          </>
        )}
      </Card>
      <Card>
        <SectionHeader title="Spreadsheet" />
        <Text className="font-body text-body text-text-muted">A CSV file with every Set Log, in your unit. It cannot be restored.</Text>
        <Button label="Export CSV" disabled={busy} onPress={exportCsv} />
      </Card>
    </Screen>
  );
}
