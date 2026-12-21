import tokens from "./tokens.json";

/** For props that take a color or a font rather than a class: navigation chrome, icons, placeholders. */
export const colors = tokens.colors;
export const fonts = tokens.fontFamily;
/** A screen title's size, in dp, for the navigation header. */
export const TITLE_SIZE = Number.parseInt(tokens.fontSize.title[0] ?? "", 10);
/** The smallest a pressable thing may be, in dp. */
export const TOUCH_TARGET = tokens.touchTarget;
/** The visible height of a list or set row, in dp; its press area is still `TOUCH_TARGET`. */
export const ROW_HEIGHT = 44;
/** What is pressed mid-set, without looking closely, in dp. */
export const LARGE_TOUCH_TARGET = tokens.largeTouchTarget;
