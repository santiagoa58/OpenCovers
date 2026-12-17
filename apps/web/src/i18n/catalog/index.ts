import type { Message } from "../define";
import agenda from "./agenda";
import assistant from "./assistant";
import auth from "./auth";
import availability from "./availability";
import common from "./common";
import dates from "./dates";
import elements from "./elements";
import errors from "./errors";
import floor from "./floor";
import layout from "./layout";
import layouts from "./layouts";
import onlinebooking from "./onlinebooking";
import pacing from "./pacing";
import plans from "./plans";
import preshift from "./preshift";
import publicprofile from "./publicprofile";
import reservation from "./reservation";
import seating from "./seating";
import setup from "./setup";
import team from "./team";
import undo from "./undo";
import venue from "./venue";
import waitlist from "./waitlist";

// One file per area keeps the work apart. Every key starts with its area's name (`agenda.title`), so no two files
// collide, which `catalog.test.ts` checks.
export const AREAS = {
  agenda,
  assistant,
  auth,
  availability,
  common,
  dates,
  elements,
  errors,
  floor,
  layout,
  layouts,
  onlinebooking,
  pacing,
  plans,
  preshift,
  publicprofile,
  reservation,
  seating,
  setup,
  team,
  undo,
  venue,
  waitlist,
};

const en = {
  ...agenda.en,
  ...assistant.en,
  ...auth.en,
  ...availability.en,
  ...common.en,
  ...dates.en,
  ...elements.en,
  ...errors.en,
  ...floor.en,
  ...layout.en,
  ...layouts.en,
  ...onlinebooking.en,
  ...pacing.en,
  ...plans.en,
  ...preshift.en,
  ...publicprofile.en,
  ...reservation.en,
  ...seating.en,
  ...setup.en,
  ...team.en,
  ...undo.en,
  ...venue.en,
  ...waitlist.en,
};

export type MessageKey = keyof typeof en;

const es: Record<MessageKey, Message> = {
  ...agenda.es,
  ...assistant.es,
  ...auth.es,
  ...availability.es,
  ...common.es,
  ...dates.es,
  ...elements.es,
  ...errors.es,
  ...floor.es,
  ...layout.es,
  ...layouts.es,
  ...onlinebooking.es,
  ...pacing.es,
  ...plans.es,
  ...preshift.es,
  ...publicprofile.es,
  ...reservation.es,
  ...seating.es,
  ...setup.es,
  ...team.es,
  ...undo.es,
  ...venue.es,
  ...waitlist.es,
};

export const CATALOG: Record<"en" | "es", Record<MessageKey, Message>> = { en, es };
