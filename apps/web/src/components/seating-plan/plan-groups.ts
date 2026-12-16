import type { PlanProblem, Service } from "@/lib/api";
import { minutesOf, refOf, type PlanRow } from "@/lib/seating-draft";
import { ALL_DAY, groupByService, type ServiceGroup } from "@/lib/seating-services";

const guestsOf = (group: ServiceGroup) => group.rows.reduce((sum, row) => sum + row.partySize, 0);
const overlap = (a: PlanRow, b: PlanRow) => minutesOf(a.time) < minutesOf(b.time) + b.stay && minutesOf(b.time) < minutesOf(a.time) + a.stay;

/** The day by service, and which of it is on screen for the service the person picked. */
export function planGroups(rows: PlanRow[], services: Service[], date: string, service: string) {
  const groups = groupByService(rows, services, date);
  const shown = groups.filter((group) => service === ALL_DAY || group.name === service || !groups.some((other) => other.name === service));
  // The tables follow the filter: the parties of that service, and whoever else is at a table while they are.
  const inService = shown.flatMap((group) => group.rows);
  const inView = rows.filter((party) => inService.some((other) => overlap(party, other)));
  // A day with lunch and dinner opens where the most guests are.
  const busiest = [...shown].sort((a, b) => guestsOf(b) - guestsOf(a))[0];
  return { groups, shown, inView, busiest };
}

/** The problems under the party they are about. */
export function problemsByParty(problems: PlanProblem[]): Map<string, PlanProblem[]> {
  const told = new Map<string, PlanProblem[]>();
  for (const problem of problems) {
    const [about] = problem.parties.map(refOf);
    if (about) told.set(about, [...(told.get(about) ?? []), problem]);
  }
  return told;
}
