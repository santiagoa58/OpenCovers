import type { MessageKey } from "@/i18n";
import type { AccentId, CornerId } from "@/lib/booking-look";
import type { Font } from "@/lib/online-booking";

export const ACCENT_NAMES: Record<AccentId, MessageKey> = {
  aubergine: "onlinebooking.accent.aubergine",
  wine: "onlinebooking.accent.wine",
  terracotta: "onlinebooking.accent.terracotta",
  ochre: "onlinebooking.accent.ochre",
  olive: "onlinebooking.accent.olive",
  forest: "onlinebooking.accent.forest",
  teal: "onlinebooking.accent.teal",
  navy: "onlinebooking.accent.navy",
  indigo: "onlinebooking.accent.indigo",
  graphite: "onlinebooking.accent.graphite",
};

export const CORNER_NAMES: Record<CornerId, MessageKey> = {
  square: "onlinebooking.corners.square",
  soft: "onlinebooking.corners.soft",
  round: "onlinebooking.corners.round",
};

export const FONT_NAMES: Record<Font, MessageKey> = {
  system: "onlinebooking.font.system",
  serif: "onlinebooking.font.serif",
  rounded: "onlinebooking.font.rounded",
};
