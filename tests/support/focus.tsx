import { createElement, useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { Keyboard } from "react-native";

type Props = {
  ref?: Ref<unknown>;
  accessibilityLabel?: string;
  value?: string;
  showSoftInputOnFocus?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
};

/** A field with the focus, by its accessible name, and what leaving it runs. */
type Field = { label: string; blur: () => void; allSelected: boolean };

/** The phone as far as typing goes: the field that has the focus, and whether the keyboard is up. */
const device: { field: Field | null; keyboardUp: boolean; hides: number; selection: { from: number; to: number } | null } = {
  field: null,
  keyboardUp: false,
  hides: 0,
  selection: null,
};

const focusOn = (field: Field) => {
  if (device.field && device.field.label !== field.label) device.field.blur();
  device.field = field;
};

export const focusedField = () => device.field?.label ?? null;
export const keyboardIsUp = () => device.keyboardUp;
/** How often a field taken off the screen has asked for the keyboard to go. Android may keep to that when another asks for it at once. */
export const keyboardHides = () => device.hides;
/** What the app selected in a field by itself, since the phone was installed. */
export const selectedByApp = () => device.selection;

/** A phone with nothing focused and its keyboard up or down; React Native's Keyboard answers for it. */
export const installPhone = ({ keyboardUp = false } = {}) => {
  device.field = null;
  device.keyboardUp = keyboardUp;
  device.hides = 0;
  device.selection = null;
  jest.spyOn(Keyboard, "isVisible").mockImplementation(() => device.keyboardUp);
  // As React Native does: the focused field is left, and the keyboard goes with it.
  jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {
    device.field?.blur();
    device.field = null;
    device.keyboardUp = false;
  });
};

/** Lets the frames pass that a focus may wait for. */
export const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

/** The user taps a field: it takes the focus and the keyboard comes up. */
export const tapField = async (label: string) => {
  const blur = () => (screen.queryByLabelText(label)?.props as Props | undefined)?.onBlur?.();
  await act(() => focusOn({ label, blur, allSelected: true }));
  device.keyboardUp = true;
  await fireEvent(screen.getByLabelText(label), "focus");
};

/** What the user types now, into the field that has the focus: over what is there while that is selected, else after it. */
export const typeOnKeyboard = async (text: string) => {
  await settle();
  if (!device.field) throw new Error("no field has the focus");
  const input = screen.getByLabelText(device.field.label);
  const typed = device.field.allSelected ? text : `${(input.props as Props).value ?? ""}${text}`;
  await fireEvent.changeText(input, typed);
  device.field.allSelected = false;
};

/**
 * React Native's TextInput as far as focus goes, which the preset's mock leaves out: `focus()` focuses the field. As on
 * Android, a focus command runs before the prop updates of its own frame, so a `showSoftInputOnFocus` that has just changed
 * is not read until the next one; and a field drawn in that frame takes the focus but not the keyboard, which then goes
 * away with the focused field it replaced. Focusing selects what the field holds, and a value the app puts there later is not
 * selected.
 */
function FocusableTextInput({ ref, ...props }: Props) {
  const latest = useRef<Props>(props);
  /** What the native field holds; a field drawn anew holds what it was drawn with. */
  const showsKeyboard = useRef(props.showSoftInputOnFocus);
  const own = useRef<Field | null>(null);
  /** Whether a frame has drawn the native field, so that Android answers its call for the keyboard. */
  const drawn = useRef(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      drawn.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (device.field === own.current && own.current && latest.current.value !== props.value) own.current.allSelected = false;
    latest.current = props;
    requestAnimationFrame(() => {
      showsKeyboard.current = props.showSoftInputOnFocus;
    });
  });
  // A field taken off the screen has no focus to keep, and the keyboard goes with it.
  useEffect(
    () => () => {
      if (device.field?.label !== String(latest.current.accessibilityLabel)) return;
      device.field = null;
      device.keyboardUp = false;
      device.hides += 1;
    },
    [],
  );
  useImperativeHandle(ref, () => ({
    setSelection: (from: number, to: number) => {
      device.selection = { from, to };
      if (own.current) own.current.allSelected = from === 0 && to === latest.current.value?.length;
    },
    focus: () => {
      // React Native leaves a field that has the focus alone.
      if (device.field && device.field === own.current) return;
      own.current = { label: String(latest.current.accessibilityLabel), blur: () => latest.current.onBlur?.(), allSelected: true };
      focusOn(own.current);
      if (showsKeyboard.current !== false && drawn.current) device.keyboardUp = true;
      latest.current.onFocus?.();
    },
  }));
  return createElement("TextInput", props);
}

/** React Native's own answer to which field has the focus. */
FocusableTextInput.State = { currentlyFocusedInput: () => device.field };

export const focusableTextInput = () => ({ __esModule: true, default: FocusableTextInput });
