import { useState } from "react";
import { Button } from "./ui/Button";
import { BottomSheet } from "./ui/BottomSheet";
import { TextField } from "./ui/TextField";

/**
 * A sheet asking for one name: a Workout Template's or a Program's, new or renamed. The primary action stays off while the
 * name is blank. A name typed but not submitted is not lost to Android back or a tap above the sheet.
 */
export function NameSheet({
  title,
  label,
  initial = "",
  placeholder,
  submitLabel,
  number = false,
  problem,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  initial?: string;
  placeholder?: string;
  submitLabel: string;
  /** Types a number instead. */
  number?: boolean;
  /** What is wrong with it as typed, said once it is submitted, which it then is not. */
  problem?: (name: string) => string | undefined;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string>();
  const submit = () => {
    if (name.trim() === "") return;
    const wrong = problem?.(name);
    if (wrong) setError(wrong);
    else onSubmit(name);
  };
  return (
    <BottomSheet title={title} onClose={onClose} unsaved={name !== initial}>
      <TextField
        label={label}
        value={name}
        onChangeText={(text) => {
          setName(text);
          setError(undefined);
        }}
        error={error}
        submitBehavior="submit"
        onSubmitEditing={submit}
        placeholder={placeholder}
        autoFocus
        {...(number && { keyboardType: "decimal-pad" })}
      />
      <Button variant="primary" size="large" label={submitLabel} disabled={name.trim() === ""} onPress={submit} />
    </BottomSheet>
  );
}
