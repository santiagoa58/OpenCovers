/** Scroll the schedule sideways so the line of the time is in view, beside the column of table names, if it is not. */
export function showTime(schedule: HTMLElement, line: HTMLElement) {
  const names = schedule.querySelector<HTMLElement>("[data-plan-table] > :first-child")?.offsetWidth ?? 0;
  const left = schedule.scrollLeft + names;
  const right = schedule.scrollLeft + schedule.clientWidth;
  if (line.offsetLeft < left || line.offsetLeft > right) schedule.scrollLeft = line.offsetLeft - names - (schedule.clientWidth - names) / 2;
}

/** Scroll the schedule up or down so the line of a table is in view under the hours, if it is not. */
export function showTable(schedule: HTMLElement, table: string) {
  const row = [...schedule.querySelectorAll<HTMLElement>("[data-plan-table]")].find((one) => one.dataset.planTable === table);
  if (!row) return;
  const hours = schedule.querySelector<HTMLElement>("[data-timeline-hours]")?.offsetHeight ?? 0;
  const top = row.offsetTop - hours;
  const below = row.offsetTop + row.offsetHeight > schedule.scrollTop + schedule.clientHeight;
  if (top < schedule.scrollTop || below) schedule.scrollTop = top;
}
