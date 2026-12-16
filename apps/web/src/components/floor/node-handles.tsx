import { RotateCwIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";
import { HANDLE, HANDLE_LEFT, HANDLE_RIGHT } from "./canvas-styles";
import type { PointerHandlers } from "./use-plan-gestures";

// A press on a handle is not the start of a drag of the table or the piece it sits on.
const keepPress = (e: React.PointerEvent) => e.stopPropagation();

/** Turns a table or a piece a quarter to the right. `above` lifts it over a piece too small to hold it. */
export function RotateHandle({ name, above, onRotate }: { name: string; above?: string | false; onRotate: () => void }) {
  const tr = useT();
  return (
    <button
      type="button"
      aria-label={tr("floor.arrange.rotateNamed", { name })}
      onPointerDown={keepPress}
      onClick={onRotate}
      className={cn(HANDLE, HANDLE_LEFT, above)}
    >
      <RotateCwIcon className="size-3" />
    </button>
  );
}

/** The handles of the piece that is picked out: turn it, take it away, and resize it by its corner. */
export function ItemHandles({
  name,
  above,
  resizeTop,
  resize,
  onRotate,
  onDelete,
}: {
  name: string;
  above: string | false;
  /** On a piece too thin to hold both, the resize handle would sit on the delete handle: it keeps clear of it. */
  resizeTop: number;
  resize: PointerHandlers;
  onRotate: () => void;
  onDelete: () => void;
}) {
  const tr = useT();
  return (
    <>
      <RotateHandle name={name} above={above} onRotate={onRotate} />
      <button
        type="button"
        aria-label={tr("floor.arrange.removeNamed", { name })}
        onPointerDown={keepPress}
        onClick={onDelete}
        className={cn(HANDLE, HANDLE_RIGHT, above)}
      >
        <XIcon className="size-3" />
      </button>
      <div
        title={tr("floor.resize")}
        style={{ top: resizeTop }}
        {...resize}
        className="absolute -right-1.5 size-3.5 cursor-nwse-resize touch-none rounded-sm border border-foreground/40 bg-card shadow-sm before:absolute before:-left-1.5 before:-top-1.5 before:-bottom-6 before:-right-6 before:content-['']"
      />
    </>
  );
}
