import { z } from "zod";
import { isCalendarDate } from "../time";

export const date = z.string().refine(isCalendarDate, "Not a calendar date, YYYY-MM-DD").describe("YYYY-MM-DD, in the restaurant's time zone");
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("24-hour HH:MM");
const tableRef = z.string().min(1).max(100);
const tableRefs = z.array(tableRef).min(1);
const seats = z.number().int().min(1);
const version = z.number().int().min(0).describe("`version` of the latest getLayouts. The change is refused when the layouts changed after it");
const layoutRef = z.string().min(1).max(100);

export const tableChanges = {
  close: tableRefs.optional().describe("Tables that cannot be used. An extra table is taken out of the room"),
  open: tableRefs.optional().describe("Closed tables to use again, or existing extra tables to put out"),
  join: z
    .array(z.object({ tables: z.array(tableRef).min(2), seats: seats.optional().describe("Seats of the joined table. Default: the sum") }))
    .min(1)
    .optional()
    .describe("Tables pushed together into one"),
  separate: tableRefs.optional().describe("Joined tables to use on their own again: naming one takes its join apart"),
  add: z
    .array(
      z
        .object({
          name: z.string().trim().min(1).max(100),
          seats,
          zone: z.string().trim().max(100).optional().describe("Area of the restaurant"),
          shape: z.enum(["round", "oval", "square", "rectangle", "long"]).optional(),
          x: z.number().int().optional().describe("Place on the floor plan, as in listTables. Default: a free place"),
          y: z.number().int().optional(),
          at: tableRef
            .optional()
            .describe("Stands where this table stands, or to the right of the tables already there: tables added at the same table stand side by side. Instead of `x` and `y`"),
        })
        .refine((table) => table.at === undefined || (table.x === undefined && table.y === undefined), "Send `at`, or `x` and `y`, not both"),
    )
    .min(1)
    .optional()
    .describe("Extra tables that the normal floor plan does not have"),
  move: z
    .array(z.object({ table: tableRef, x: z.number().int(), y: z.number().int(), rotation: z.number().int().optional().describe("Degrees") }))
    .min(1)
    .optional()
    .describe("Tables that stand somewhere else on the floor plan, by the x and y of listTables. An extra table is moved itself"),
};
export type TableChanges = z.infer<z.ZodObject<typeof tableChanges>>;
export const changesTables = (input: TableChanges) => (Object.keys(tableChanges) as (keyof TableChanges)[]).some((key) => input[key] !== undefined);

export const TABLES_BY = "Name tables by id or exact name. For a whole area, name each of its tables.";
export const APPROVED = "The person approves it in the app before it is applied.";

export const switchInput = z
  .object({
    version,
    layout: layoutRef
      .optional()
      .describe('Id or name of the layout to use, or "normal" for the normal floor plan. Left out, the table changes are made to whatever is on at that time'),
    ...tableChanges,
    until: z
      .union([z.literal("today"), z.literal("changed"), time])
      .optional()
      .describe('For a change that starts now: "today" is the rest of today and the default, "changed" is until someone changes it, or a time. A time that has passed is tomorrow\'s'),
    date: date.optional().describe("For a change that starts another day, or later today: its date. Left out, the change starts now"),
    from: time.optional().describe("With `date`: the hour it starts. Without `from` and `to` it is the whole day"),
    to: time.optional().describe("With `date`: the hour it ends. At or before `from`, it is the next day's"),
  })
  .refine((input) => input.layout !== undefined || changesTables(input), "Name a layout, or say what changes about the tables")
  .refine((input) => (input.from === undefined) === (input.to === undefined), "Send both `from` and `to`, or neither")
  .refine((input) => input.from === undefined || input.from !== input.to, "`from` and `to` are the same time")
  .refine((input) => input.date !== undefined || input.from === undefined, "`from` and `to` need a `date`")
  .refine((input) => input.date === undefined || input.until === undefined, "`until` is for a change that starts now. With a `date`, use `from` and `to`");

export const scheduleInput = z
  .object({
    id: z.string().min(1).max(100).optional().describe("From getLayouts, to keep or change that one"),
    from: date.optional().describe("First day. Left out: no first day"),
    until: date.optional().describe("Last day, inclusive. Left out: no last day"),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1).optional().describe("1 Monday to 7 Sunday. Default: every day"),
    start: time.optional().describe("Left out with `end`: whole days"),
    end: time.optional().describe("At or before `start`, it is the next day's"),
    first: z.boolean().optional().describe("Put it above every other schedule. A new one always is"),
  })
  .refine(({ from, until }) => !from || !until || from <= until, "`from` is after `until`")
  .refine(({ start, end }) => (start === undefined) === (end === undefined), "Send both `start` and `end`, or neither")
  .refine(({ start, end }) => start === undefined || start !== end, "`start` and `end` are the same time");

export const saveInput = z
  .object({
    version,
    layout: layoutRef.optional().describe("Id or name of the layout to change. Leave it out to create one"),
    name: z.string().trim().min(1).max(100).optional().describe("Name of the new layout, or a new name for an existing one"),
    ...tableChanges,
    schedules: z
      .array(scheduleInput)
      .optional()
      .describe("When this layout is on by itself. Replaces all its schedules, so send the ones to keep too. An empty list: never by itself. Left out: no change"),
  })
  .refine((input) => input.layout !== undefined || input.name !== undefined, "A new layout needs a name")
  .refine((input) => input.name !== undefined || input.schedules !== undefined || changesTables(input), "Send at least one thing to change");

export const removeInput = z.object({ version, layout: layoutRef.describe("Id or name of the layout to delete") });

export const takeBackInput = z.object({
  version,
  what: z
    .enum(["end_current", "drop_planned", "undo_last_change"])
    .describe("end_current: end what someone chose that is on now. drop_planned: drop something planned for later. undo_last_change: put back what the last change of the layouts replaced"),
  plannedId: z.string().min(1).max(100).optional().describe("For drop_planned: its id, from getLayouts"),
});

export const inputs = { switchLayout: switchInput, saveLayout: saveInput, removeLayout: removeInput, takeBackLayout: takeBackInput };
export type LayoutToolName = keyof typeof inputs;
export const LAYOUT_WRITE_TOOLS = Object.keys(inputs) as LayoutToolName[];
