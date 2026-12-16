import { domLayout } from "motion/react";

/**
 * What Motion can do in this app: animations, exits and layout (the sliding pill, rows closing a gap). No drag: the
 * sheets' pull is our own (components/ui/drag-gesture.ts). Loaded after the first paint, in its own chunk.
 */
export default domLayout;
