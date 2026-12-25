import { colors, fonts, HEADER_TITLE_SIZE } from "../theme";

/** What every stack's header shares: it is part of the screen, not a bar over it. Each route's title is set by the layout that holds it. */
export const stackScreenOptions = {
  headerTitleStyle: { fontFamily: fonts.display, fontSize: HEADER_TITLE_SIZE },
  headerStyle: { backgroundColor: colors.bg },
  headerShadowVisible: false,
};
