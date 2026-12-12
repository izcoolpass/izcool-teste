/**
 * The back-office sidebar's collapsed choice (lg+). Kept in a cookie, not in storage, so the server
 * paints the right width on the first frame. Not sensitive: a layout preference only.
 */
export const SIDEBAR_COOKIE = "izc-sidebar";

export const isSidebarCollapsed = (value: string | undefined): boolean => value === "collapsed";

export const sidebarCookie = (collapsed: boolean): string =>
  `${SIDEBAR_COOKIE}=${collapsed ? "collapsed" : "expanded"}; Path=/; Max-Age=31536000; SameSite=Lax`;
