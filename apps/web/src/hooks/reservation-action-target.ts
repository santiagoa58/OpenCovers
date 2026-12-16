/** What an action needs to know about the reservation it changes. */
export interface ActionTarget {
  id: string;
  status: string;
  guest?: { name?: string };
  tables?: string[];
}
