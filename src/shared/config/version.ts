import pkg from "../../../package.json";

/** D172 — the release number, `year.month.release of the month`. package.json is the only place to change it. */
export const APP_VERSION: string = pkg.version;
