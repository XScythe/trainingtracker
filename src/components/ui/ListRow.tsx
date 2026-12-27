import { Fragment, type ReactNode } from "react";
import { Pressable, Text, View, type GestureResponderEvent } from "react-native";
import { BUTTON_HEIGHT, colors } from "../../theme";
import { Icon, type IconName } from "./Icon";

/** How far a one-line subtitle shrinks before it is cut off: further, and a caption stops being readable. */
const SMALLEST_SUBTITLE = 0.8;

function Marked({ text, parts }: { text: string; parts: readonly (readonly [number, number])[] }) {
  return parts.map(([from, to], i) => (
    <Fragment key={from}>
      {text.slice(i === 0 ? 0 : parts[i - 1]![1], from)}
      <Text className="text-text">{text.slice(from, to)}</Text>
      {i === parts.length - 1 && text.slice(to)}
    </Fragment>
  ));
}

/**
 * One item of a list; with `onPress` the whole row is the button. `name` completes its accessible name and
 * `accessibilityLabel` replaces it. `role="link"` is for navigation, where a `Link asChild` around the row gives it its press.
 * With `selected` the row is one of several to choose between: a radio button, marked, with no chevron.
 */
export function ListRow({
  title,
  marked,
  titleLines,
  subtitle,
  oneLineSubtitle = false,
  name,
  accessibilityLabel,
  role = "button",
  testID,
  icon,
  leading,
  trailing,
  disabled = false,
  selected,
  tone,
  chevron = true,
  expanded,
  onPress,
}: {
  title: string;
  /** The parts of the title to stand out, from and to a letter, such as what was searched for: the rest is dimmed. */
  marked?: readonly (readonly [from: number, to: number])[] | undefined;
  /** The most lines the title takes, for a list whose rows are to stay alike. */
  titleLines?: number;
  subtitle?: string | undefined;
  /** The subtitle stays on one line, made smaller and then cut off; for one that the row's action shows in full. */
  oneLineSubtitle?: boolean;
  name?: string;
  accessibilityLabel?: string;
  role?: "button" | "link";
  testID?: string;
  icon?: IconName;
  /** Drawn in the place of an icon, such as an Exercise's photo. */
  leading?: ReactNode;
  trailing?: ReactNode;
  disabled?: boolean;
  selected?: boolean;
  /** `danger` for a row that destroys data: its title in `danger`. */
  tone?: "danger";
  /** Without it a pressable row shows no chevron, for a row that has controls of its own beside it. */
  chevron?: boolean;
  /** For a row that opens in its place: whether it is open. Its chevron points down, and up while it is. */
  expanded?: boolean;
  onPress?: ((event: GestureResponderEvent) => void) | undefined;
}) {
  const row = "flex-row items-center gap-3 py-2";
  const choice = selected !== undefined;
  const content = (
    <>
      {choice ? (
        <Icon name={selected ? "radiobox-marked" : "radiobox-blank"} color={colors[selected ? "on-tonal" : "text-muted"]} />
      ) : (
        (leading ??
        (icon && (
          <View className="h-11 w-11 items-center justify-center rounded-cell bg-surface-raised">
            <Icon name={icon} size={22} />
          </View>
        )))
      )}
      <View className="flex-1">
        <Text
          numberOfLines={titleLines}
          className={`font-strong text-body ${disabled || marked?.length ? "text-text-muted" : tone === "danger" ? "text-danger" : "text-text"}`}
        >
          {marked?.length ? <Marked text={title} parts={marked} /> : title}
        </Text>
        {subtitle && (
          <Text
            numberOfLines={oneLineSubtitle ? 1 : undefined}
            adjustsFontSizeToFit={oneLineSubtitle || undefined}
            minimumFontScale={oneLineSubtitle ? SMALLEST_SUBTITLE : undefined}
            className="font-body text-caption text-text-muted"
          >
            {subtitle}
          </Text>
        )}
      </View>
      {trailing}
    </>
  );
  if (!onPress && role !== "link") {
    return (
      <View testID={testID} style={{ minHeight: BUTTON_HEIGHT }} className={row}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole={choice ? "radio" : role}
      // Set, so that the icons' glyphs never become part of the name.
      accessibilityLabel={accessibilityLabel ?? (name ? `${title} ${name}` : title)}
      accessibilityHint={subtitle}
      accessibilityState={choice ? { checked: selected, disabled } : { disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: BUTTON_HEIGHT }}
      className={`${row} active:opacity-80`}
    >
      {content}
      {!choice && chevron && (
        <Icon name={expanded === undefined ? "chevron-right" : expanded ? "chevron-up" : "chevron-down"} color={colors["text-muted"]} />
      )}
    </Pressable>
  );
}
