import { useAppData } from "./AppDataProvider";
import { Button } from "./ui/Button";
import { SectionHeader } from "./ui/SectionHeader";
import { WeighInForm } from "./WeighInForm";

/** Onboarding's optional first Weigh-in. */
export function FirstWeighInStep({ onDone }: { onDone: () => void }) {
  const api = useAppData();
  return (
    <WeighInForm
      initial={null}
      topInset
      intro={<SectionHeader title="Your first Weigh-in" />}
      actions={<Button label="Skip" onPress={onDone} />}
      onSave={(input) => {
        api.addWeighIn(input);
        onDone();
      }}
    />
  );
}
