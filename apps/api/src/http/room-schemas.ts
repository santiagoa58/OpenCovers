import { z } from "zod";

/** Transport schemas. Capacity and allocation rules remain in the domain services. */
const layoutCoordinate = z.number().finite();
const layoutFields = {
  x: layoutCoordinate.optional(),
  y: layoutCoordinate.optional(),
  rotation: layoutCoordinate.optional(),
};

// TODO(floor): width and height accept 0, negative and huge numbers, and `type` and `label` have no limit. An item of
// width -40 or 1e12 is stored and breaks the floor drawing. Require positive, bounded sizes and bounded strings (also in
// floorItemLayoutSchema below).
export const floorItemSchema = z.strictObject({
  type: z.string().min(1),
  label: z.string().optional(),
  posX: layoutCoordinate.optional(),
  posY: layoutCoordinate.optional(),
  width: layoutCoordinate.optional(),
  height: layoutCoordinate.optional(),
});

export const floorItemLayoutSchema = z.strictObject({
  ...layoutFields,
  width: layoutCoordinate.optional(),
  height: layoutCoordinate.optional(),
});

export const tableSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  seats: z.number().int().min(1),
  zone: z.string().optional(),
  shape: z.string().optional(),
});

export const tableLayoutSchema = z.strictObject(layoutFields);

const weekdaysSchema = z.array(z.number().int().min(1).max(7)).min(1).max(7);

export const serviceSchema = z.strictObject({
  name: z.string().min(1),
  openStart: z.string(),
  openEnd: z.string(),
  minPartySize: z.number().int().min(1).nullable().optional(),
  maxPartySize: z.number().int().min(1).nullable().optional(),
  days: weekdaysSchema.optional(),
});
