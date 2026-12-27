import { TextInput } from "react-native";

/** Whether a field has the focus, and with it the keyboard. */
export const fieldInFocus = () => Boolean(TextInput.State.currentlyFocusedInput());
