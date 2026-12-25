import { useState } from "react";
import { Text, View } from "react-native";
import type { Exercise } from "../data/api";
import { instructionSteps } from "../domain/instruction-steps";
import { colors } from "../theme";
import { sentence } from "./sessionFormat";
import { Icon } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";
import { Tag } from "./ui/Tag";

/** What an Exercise trains, with what, and what the user made of it. */
export function ExerciseTags({ exercise }: { exercise: Exercise }) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {exercise.excluded && (
        <Tag tone="warning" icon="eye-off-outline" label="Excluded" accessibilityLabel="Excluded: never offered as an Alternative" />
      )}
      {exercise.primaryMuscles.map((muscle) => (
        <Tag key={muscle} tone="tonal" icon="arm-flex" label={sentence(muscle)} accessibilityLabel={`Primary muscle ${muscle}`} />
      ))}
      {exercise.secondaryMuscles.map((muscle) => (
        <Tag key={muscle} icon="arm-flex-outline" label={sentence(muscle)} accessibilityLabel={`Secondary muscle ${muscle}`} />
      ))}
      <Tag
        icon="dumbbell"
        label={exercise.equipment === null ? "Equipment not listed" : sentence(exercise.equipment)}
        accessibilityLabel={`Equipment ${exercise.equipment ?? "not listed"}`}
      />
      <Tag
        icon="axis-arrow"
        label={sentence(exercise.movementPattern)}
        accessibilityLabel={`Movement pattern ${exercise.movementPattern}`}
      />
      {exercise.custom && <Tag icon="account-outline" label="Custom" accessibilityLabel="Custom Exercise" />}
      {exercise.overridden && <Tag icon="pencil-outline" label="Edited" accessibilityLabel="Bundled Exercise, edited by you" />}
    </View>
  );
}

/** The few things to think of during a set, large enough for a phone on the floor. */
export function Cues({ cues }: { cues: readonly string[] }) {
  if (cues.length === 0) return null;
  return (
    <View testID="cues" className="gap-3">
      {cues.map((cue) => (
        <View key={cue} className="flex-row gap-3">
          <View className="h-7 w-7 items-center justify-center rounded-full bg-tonal">
            <Icon name="check" size={18} color={colors["on-tonal"]} />
          </View>
          <Text className="flex-1 font-strong text-heading text-text">{cue}</Text>
        </View>
      ))}
    </View>
  );
}

/** What the user noted about an Exercise. */
export function ExerciseNotes({ notes }: { notes: string }) {
  if (notes === "") return null;
  return (
    <View className="flex-row gap-3">
      <Icon name="note-text-outline" color={colors["text-muted"]} />
      <Text className="flex-1 font-body text-body text-text">{notes}</Text>
    </View>
  );
}

/** The instructions, a row for each step with its number, and a line for each sentence in it. */
export function Steps({ instructions }: { instructions: readonly string[] }) {
  return (
    <View className="gap-2">
      {instructionSteps(instructions).map((sentences, i) => (
        <View key={i} testID="instruction-step" className="flex-row gap-3 rounded-control bg-surface p-4">
          <Text style={{ fontVariant: ["tabular-nums"] }} className="min-w-5 font-display text-heading text-text-muted">
            {i + 1}
          </Text>
          <View className="flex-1 gap-2">
            {sentences.map(({ text, aside }, line) => (
              <Text key={line} className={`font-body ${aside ? "text-caption text-text-muted" : "text-body text-text"}`}>
                {text}
              </Text>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/** The instructions behind the press that asks for them: they are read once, the cues every time. */
export function HowTo({ instructions }: { instructions: readonly string[] }) {
  const [open, setOpen] = useState(false);
  if (instructions.length === 0) return null;
  return (
    <View className="gap-2">
      <PressArea
        accessibilityLabel="How to, step by step"
        expanded={open}
        className="flex-row items-center gap-3 rounded-control bg-surface px-4"
        onPress={() => setOpen(!open)}
      >
        <Icon name="format-list-numbered" color={colors["text-muted"]} />
        <Text className="flex-1 font-strong text-body text-text">How to, step by step</Text>
        <Icon name={open ? "chevron-up" : "chevron-down"} color={colors["text-muted"]} />
      </PressArea>
      {open && <Steps instructions={instructions} />}
    </View>
  );
}
