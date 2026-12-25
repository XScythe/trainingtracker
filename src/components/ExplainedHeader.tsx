import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { RoundButton } from "./ui/RoundButton";
import { SectionHeader } from "./ui/SectionHeader";

/** A section's heading with how its numbers are counted behind an info icon: read once, and out of the way from then on. */
export function ExplainedHeader({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SectionHeader
        title={title}
        action={<RoundButton icon="information-outline" accessibilityLabel={`About ${about}`} onPress={() => setOpen(!open)} />}
      />
      {open && <View className="gap-2">{children}</View>}
    </>
  );
}
