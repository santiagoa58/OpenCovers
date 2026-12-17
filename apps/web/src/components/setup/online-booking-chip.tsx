import type { ReactNode } from "react";
import { CheckIcon } from "lucide-react";
import { cn } from "cn";
import { CheckboxCard } from "@/components/ui/checkbox";

/** A checkbox drawn as a pill (Radix's checkbox, through `ui/checkbox`); its words name it. */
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
    <CheckboxCard
      checked={checked}
      disabled={disabled}
      onCheckedChange={(on) => onChange(on === true)}
      className={cn(
        "group/chip inline-flex min-h-10 items-center gap-1.5 rounded-full border bg-card px-4 py-1.5 text-sm font-medium text-muted-foreground",
        "data-[state=unchecked]:hover:bg-muted data-[state=checked]:border-tint data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground",
      )}
    >
      {/* The tick is the second sign of "on", for people who do not tell the two fills apart. */}
      <CheckIcon aria-hidden="true" className="hidden size-4 group-data-[state=checked]/chip:block" />
      <span className={cn("inline-block", !verbatim && "first-letter:uppercase")}>{children}</span>
    </CheckboxCard>
  );
}
