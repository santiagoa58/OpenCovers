import type { ReactNode } from "react";
import { CheckIcon } from "lucide-react";
import { cn } from "cn";

/** A checkbox drawn as a pill. The real input stays in the page, so labels and the keyboard work as before. */
export function Chip({
  checked,
  onChange,
  disabled,
  verbatim,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Shows the label as written. A zone name is an exact identifier, so its first letter is not capitalised. */
  verbatim?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        className={cn(
          "inline-flex min-h-10 items-center gap-1.5 rounded-full border bg-card px-4 py-1.5 text-sm font-medium text-muted-foreground transition-colors",
          "hover:bg-muted peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground",
          "peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50",
          // The tick is the second sign of "on", for people who do not tell the two fills apart.
          "[&>svg]:hidden peer-checked:[&>svg]:block",
        )}
      >
        <CheckIcon aria-hidden="true" className="size-4" />
        <span className={cn("inline-block", !verbatim && "first-letter:uppercase")}>{children}</span>
      </span>
    </label>
  );
}

