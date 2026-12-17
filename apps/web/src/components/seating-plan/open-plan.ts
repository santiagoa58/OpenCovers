import { useNavigation } from "@/components/layout/navigation";
import { todayIso } from "@/lib/date";
import { setUrlParams } from "@/lib/url-state";

export const openPlan = (date: string) => setUrlParams({ plan: date });

/** A day that is over has nothing left to plan, and a person who can only view cannot plan it. */
export const usePlanning = (date: string) => useNavigation()?.role !== "read" && date >= todayIso();
