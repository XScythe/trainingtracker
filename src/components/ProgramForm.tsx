import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { ProgramSettings } from "../data/api";
import { GOAL_PROFILES } from "../domain/program";

/** A Program's name and Goal Profile, chosen from the five. */
export function ProgramForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: ProgramSettings;
  submitLabel: string;
  onSubmit: (settings: ProgramSettings) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [goalProfile, setGoalProfile] = useState(initial.goalProfile);
  const blank = name.trim() === "";
  return (
    <View>
      <Text className="text-sm text-gray-600">Name</Text>
      <TextInput
        accessibilityLabel="Program name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Upper Lower"
        className="mb-3 border-b border-gray-300 py-1 text-base"
      />
      <Text className="text-sm text-gray-600">Goal Profile</Text>
      <View className="mb-3">
        {GOAL_PROFILES.map((goal) => (
          <Pressable
            key={goal}
            accessibilityRole="radio"
            accessibilityLabel={goal}
            accessibilityState={{ checked: goal === goalProfile }}
            onPress={() => setGoalProfile(goal)}
            className="py-1"
          >
            <Text className={goal === goalProfile ? "font-bold text-blue-700" : "text-gray-800"}>
              {goal === goalProfile ? "● " : "○ "}
              {goal}
            </Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        accessibilityState={{ disabled: blank }}
        disabled={blank}
        onPress={() => onSubmit({ name, goalProfile })}
        className="py-1"
      >
        <Text className={blank ? "text-gray-400" : "text-blue-700"}>{submitLabel}</Text>
      </Pressable>
    </View>
  );
}
