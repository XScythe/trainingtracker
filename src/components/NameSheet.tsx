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
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  initial?: string;
  placeholder?: string;
  submitLabel: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <BottomSheet title={title} onClose={onClose} unsaved={name !== initial}>
      <TextField label={label} value={name} onChangeText={setName} placeholder={placeholder} autoFocus />
      <Button variant="primary" shape="card" label={submitLabel} disabled={name.trim() === ""} onPress={() => onSubmit(name)} />
    </BottomSheet>
  );
}
