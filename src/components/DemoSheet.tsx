import { useState } from "react";
import { Modal, View } from "react-native";
import type { Exercise } from "../data/api";
import { ExerciseDemo } from "./ExerciseDemo";
import { Cues, ExerciseNotes, ExerciseTags, Steps } from "./ExerciseGuide";
import { ReportableView } from "./ReportableView";
import { Button } from "./ui/Button";
import { RoundButton } from "./ui/RoundButton";
import { Screen } from "./ui/Screen";
import { SectionHeader } from "./ui/SectionHeader";

function Demo({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
  const [steps, setSteps] = useState(false);
  return (
    <Screen
      topInset
      footer={
        // At the bottom, where the thumb is; both stay there however far the steps are read.
        <View className="flex-row items-center gap-3">
          <View className="flex-1">
            {exercise.instructions.length > 0 && (
              <Button
                label={steps ? "Back to the cues" : "How to, step by step"}
                icon={steps ? "check" : "format-list-numbered"}
                size="compact"
                onPress={() => setSteps(!steps)}
              />
            )}
          </View>
          <RoundButton look="plain" icon="close" accessibilityLabel={`Close demo ${exercise.name}`} onPress={onClose} />
        </View>
      }
    >
      <ExerciseDemo exerciseId={exercise.id} />
      <SectionHeader variant="title" title={exercise.name} />
      {steps ? (
        <Steps instructions={exercise.instructions} />
      ) : (
        <>
          <Cues cues={exercise.cues} />
          <ExerciseNotes notes={exercise.notes} />
          <ExerciseTags exercise={exercise} />
        </>
      )}
    </Screen>
  );
}

/** An Exercise's demo and cues over the Session, for a glance between two sets; closed, it is at the same set. */
export function DemoSheet({ exercise, visible, onClose }: { exercise: Exercise; visible: boolean; onClose: () => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <ReportableView source={["sessions", "[id]", "demo"]}>
        <Demo exercise={exercise} onClose={onClose} />
      </ReportableView>
    </Modal>
  );
}
