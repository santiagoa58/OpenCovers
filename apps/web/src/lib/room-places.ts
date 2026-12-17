import { NODE } from "@/components/floor/canvas-styles";
import type { Table } from "@/lib/api";

// A table of the grid takes its own square, with a gap beside it and room under it for the name of its party.
const ACROSS = NODE + 24;
const DOWN = NODE + 40;

const placeOf = (table: Table) => `${table.posX},${table.posY}`;

/** Every table has a place of its own on the floor plan: none is missing and none stands on another. */
export function hasPlaces(tables: Table[]): boolean {
  const drawn = tables.every((table) => Number.isFinite(table.posX) && Number.isFinite(table.posY));
  return drawn && new Set(tables.map(placeOf)).size === tables.length;
}

/**
 * The tables where they stand on the floor plan. A room whose tables have no places of their own is laid out as a
 * grid instead, in the order given, as near to a square as it goes.
 */
export function roomPlaces(tables: Table[]): Table[] {
  if (hasPlaces(tables)) return tables;
  const columns = Math.max(1, Math.ceil(Math.sqrt(tables.length)));
  return tables.map((table, i) => ({ ...table, posX: (i % columns) * ACROSS, posY: Math.floor(i / columns) * DOWN, rotation: 0 }));
}
