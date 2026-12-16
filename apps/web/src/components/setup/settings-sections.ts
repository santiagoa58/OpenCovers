import type { MessageKey } from "@/i18n";
import type { SettingsTab } from "@/lib/settings-section";

export interface Section {
  id: SettingsTab;
  label: MessageKey;
  description: MessageKey;
  adminOnly?: boolean;
}

/** In the order of `SETTINGS_TABS`: what a restaurant changes most comes first, what it rarely opens comes last. */
export const SECTIONS: Section[] = [
  { id: "room", label: "setup.section.room.label", description: "setup.section.room.description" },
  { id: "venue", label: "setup.section.venue.label", description: "setup.section.venue.description" },
  { id: "appearance", label: "setup.section.appearance.label", description: "setup.section.appearance.description" },
  { id: "extras", label: "setup.section.extras.label", description: "setup.section.extras.description", adminOnly: true },
];

export const tabId = (id: string) => `settings-tab-${id}`;

/**
 * Sections whose cards hold an edited form in local state. They are mounted the first time they are opened and then
 * kept mounted (hidden), so switching tabs never discards unsaved edits. The others are mounted only while open:
 * Appearance saves on the tap, Tables & hours saves through dialogs, and the floor layout keeps its unsaved draft in
 * a store of its own (`floor-draft.ts`), so it survives the tab being closed.
 */
export const KEEP_MOUNTED = new Set<SettingsTab>(["venue", "extras"]);
