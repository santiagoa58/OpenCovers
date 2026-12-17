import type { Navigation } from "@/components/layout/navigation";
import type { ViewId } from "@/components/layout/nav-items";
import { setUrlParams, validDate } from "@/lib/url-state";
import { isPlanTool, PLAN_TOOLS, runPlanTool, type PlanContext } from "./plan-tools";

/** The tools of the assistant that run here, on the person's device: the seating plan's, and the way to a screen. */
export const APP_TOOLS = [...PLAN_TOOLS, "openScreen"] as const;
export type AppTool = (typeof APP_TOOLS)[number];
export const isAppTool = (name: string): name is AppTool => (APP_TOOLS as readonly string[]).includes(name);

/** Where each screen the assistant can name lives. `section` is a part of Settings. */
export const SCREENS: Record<string, { view: ViewId; section?: string }> = {
  floor: { view: "floor" },
  agenda: { view: "agenda" },
  plan: { view: "plan" },
  availability: { view: "availability" },
  waitlist: { view: "waitlist" },
  team: { view: "team" },
  tables: { view: "setup", section: "tables" },
  services: { view: "setup", section: "services" },
  floor_layout: { view: "setup", section: "floor" },
  venue: { view: "setup", section: "venue" },
  appearance: { view: "setup", section: "appearance" },
  online: { view: "setup", section: "online" },
  email: { view: "setup", section: "email" },
  profile: { view: "setup", section: "profile" },
  outside: { view: "setup", section: "outside" },
  developers: { view: "setup", section: "developers" },
};

function openScreen({ screen, date }: { screen: string; date?: string }, navigation: Navigation | null): object {
  const place = SCREENS[screen];
  if (!place || !navigation) return { ok: false, code: "screen_not_found" };
  if (place.view === "team" && navigation.role !== "admin") return { ok: false, code: "forbidden" };
  if (place.view === "plan" && navigation.role === "read") return { ok: false, code: "forbidden" };
  if (date !== undefined && !validDate(date)) return { ok: false, code: "not_a_date", about: date };
  navigation.goTo(place.view, place.section);
  // The day belongs to the screen that has just opened, so it is not a step of its own for the Back button.
  // On the plan screen a day is that day's plan, opened over the list; without one the list is shown.
  if (date && place.view === "plan") setUrlParams({ plan: date }, "replace");
  else if (date && place.view !== "setup" && place.view !== "team") setUrlParams({ date }, "replace");
  return { ok: true, screen };
}

/** Run a call and answer it. */
export async function runAppTool(name: AppTool, input: unknown, context: PlanContext, navigation: Navigation | null): Promise<object> {
  return isPlanTool(name) ? runPlanTool(name, input, context) : openScreen(input as { screen: string; date?: string }, navigation);
}

/** Whether the answer is behind the panel where it covers the screen. */
export const showsScreen = (name: AppTool, output: object): boolean =>
  (name === "reportGuestList" || name === "openScreen") && "ok" in output && output.ok === true;
