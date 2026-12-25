import tokens from "./tokens.json";

/** For props that take a color or a font rather than a class: navigation chrome, icons, placeholders. */
export const colors = tokens.colors;
export const fonts = tokens.fontFamily;
/** The smallest a pressable thing may be, in dp. */
export const TOUCH_TARGET = tokens.touchTarget;
/** A button's height, in dp. */
export const BUTTON_HEIGHT = tokens.buttonHeight;
/** The height of a screen's main button, in dp. */
export const LARGE_BUTTON_HEIGHT = tokens.largeButtonHeight;
/** A set's ✓, in dp, and the box drawn in it: the table has a column for it down to a 320 dp screen. */
export const CHECK_TARGET = 56;
export const CHECK_BOX = 48;
/** What is pressed mid-set, without looking closely, in dp. */
export const LARGE_TOUCH_TARGET = tokens.largeTouchTarget;
/** The one button of the player: Done and Start, in dp. */
export const PLAYER_BUTTON_HEIGHT = tokens.playerButtonHeight;
/** The top corners of a sheet, in dp, for a view that takes no class. */
export const SHEET_RADIUS = Number.parseInt(tokens.radius.sheet, 10);
