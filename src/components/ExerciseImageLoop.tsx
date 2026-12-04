import { useEffect, useState } from "react";
import { Image } from "react-native";
import { exerciseImages } from "../data/exerciseImages";

export function ExerciseImageLoop({ exerciseId }: { exerciseId: string }) {
  const sources = exerciseImages[exerciseId] ?? [];
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (sources.length < 2) return;
    const timer = setInterval(() => setFrame((f) => (f + 1) % sources.length), 1000);
    return () => clearInterval(timer);
  }, [sources.length]);

  if (sources.length === 0) return null;
  return (
    <Image
      accessibilityLabel="Exercise demonstration"
      source={sources[frame]}
      resizeMode="contain"
      style={{ width: "100%", aspectRatio: 1.4 }}
    />
  );
}
