import { useState } from "react";
import { Keyboard, Modal, Pressable, View } from "react-native";
import { TOUCH_TARGET } from "../../theme";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";

/** The longest a menu waits for what comes before it. A tap must not seem lost. */
const BEFORE_MS = 400;

/** The ⋮ that opens what else can be done, Android's own sign for it. */
export function MoreButton({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={{ minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET }}
      className="items-center justify-center active:opacity-80"
    >
      <Icon name="dots-vertical" />
    </Pressable>
  );
}

/**
 * The navigation header's overflow menu: actions that belong to no one screen's content. `before` runs with the screen still as it was,
 * and the menu opens once it is done.
 */
export function HeaderMenu({
  items,
  before,
}: {
  items: { label: string; icon?: IconName; onPress: () => void }[];
  before?: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <MoreButton
        accessibilityLabel="More options"
        onPress={() => {
          const show = () => {
            // A focused field gets the keyboard back on Android when the menu's window closes.
            Keyboard.dismiss();
            setOpen(true);
          };
          if (before) void Promise.race([before(), new Promise((done) => setTimeout(done, BEFORE_MS))]).then(show, show);
          else show();
        }}
      />
      {open && (
        <Modal transparent visible onRequestClose={close}>
          <View className="flex-1 items-end p-2">
            {/* Behind the menu: a tap anywhere else closes it. */}
            <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={close} className="absolute inset-0" />
            <View className="mt-12 gap-2 rounded-card bg-surface p-2">
              {items.map((item) => (
                <Button
                  key={item.label}
                  label={item.label}
                  {...(item.icon && { icon: item.icon })}
                  onPress={() => {
                    close();
                    item.onPress();
                  }}
                />
              ))}
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}
