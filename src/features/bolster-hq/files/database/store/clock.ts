import { dayText } from "../model";

/** The day it is here, as databases write it. */
export const today = () => dayText(new Date());

/** How this person writes dates and numbers. */
export const locale = () => navigator.language || "en";

type WithWeek = Intl.Locale & {
  weekInfo?: { firstDay: number };
  getWeekInfo?: () => { firstDay: number };
};

/** 0 when weeks start on Sunday here, 1 for Monday. */
export function weekStart(): number {
  try {
    const here = new Intl.Locale(locale()) as WithWeek;
    const info = here.getWeekInfo?.() ?? here.weekInfo;
    return info ? info.firstDay % 7 : 1;
  } catch {
    return 1;
  }
}
