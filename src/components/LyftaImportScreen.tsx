import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import type { ImportResult } from "../data/imports";
import type { ImportSummary } from "../domain/lyfta-import";
import { useAppData } from "./AppDataProvider";
import { FigureRow } from "./FigureRow";
import { ImportReview } from "./ImportReview";
import { pickLyftaExport } from "./pickLyftaExport";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { IconHeader } from "./ui/IconHeader";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

type Outcome = { result: ImportResult } | { problem: string };

const count = (label: string, n: number) => ({ label, value: String(n), text: `${label} ${n}` });

function Summary({ summary: { imported, duplicates, waitingForReview, warnings } }: { summary: ImportSummary }) {
  const router = useRouter();
  return (
    <>
      <Card testID="import-summary">
        <SectionHeader title="Import summary" />
        <View>
          <FigureRow testID="import-imported" figure={count("Imported", imported)} />
          <FigureRow testID="import-duplicates" figure={count("Skipped as duplicates", duplicates)} />
          <FigureRow testID="import-waiting" figure={count("Waiting for review", waitingForReview)} />
        </View>
        {waitingForReview > 0 && (
          <Text className="font-body text-caption text-text-muted">To finish it later, choose the same file again.</Text>
        )}
        <Button label="View history" onPress={() => router.dismissTo("/")} />
      </Card>
      {warnings.length > 0 && (
        <Card>
          <IconHeader icon="alert-outline" title={`Warnings (${warnings.length})`} />
          {warnings.map((warning) => (
            <Text key={warning} testID="import-warning" className="font-body text-body text-warning">
              {warning}
            </Text>
          ))}
        </Card>
      )}
    </>
  );
}

/**
 * Imports the history of a Lyfta xlsx export the user picks, says what became of its Sessions, and leads to the review of
 * the names it did not know.
 */
export function LyftaImportScreen() {
  const api = useAppData();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const result = outcome && "result" in outcome ? outcome.result : null;
  const toReview = result !== null && result.unmatched.length > 0;

  const choose = async () => {
    setBusy(true);
    try {
      const bytes = await pickLyftaExport();
      if (bytes !== null) setOutcome({ result: api.importLyftaExport(bytes) });
    } catch (error) {
      setOutcome({ problem: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          {toReview && <Button variant="primary" size="large" label="Review exercise names" onPress={() => setReviewing(true)} />}
          <Button variant={toReview ? "secondary" : "primary"} label="Choose Lyfta export" disabled={busy} onPress={() => void choose()} />
        </>
      }
    >
      <Card>
        <IconHeader icon="file-import-outline" title="From Lyfta" />
        <Text className="font-body text-body text-text-muted">An .xlsx file, in kg and km.</Text>
      </Card>
      {outcome && "problem" in outcome && (
        <Card>
          <Text accessibilityRole="alert" className="font-body text-body text-danger">
            {outcome.problem}
          </Text>
        </Card>
      )}
      {result && <Summary summary={result} />}
      {reviewing && result && (
        <ImportReview result={result} onImported={(next) => setOutcome({ result: next })} onClose={() => setReviewing(false)} />
      )}
    </Screen>
  );
}
