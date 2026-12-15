import { cn } from "cn";
import { useT } from "@/i18n";

/**
 * The tables a party holds, each as a small tag. A tag reads as "a table" at a glance, so its name is never taken
 * for part of the number of guests beside it.
 */
export function TableTags({ names, className }: { names: string[]; className?: string }) {
  const t = useT();
  return (
    <span className={cn("inline-flex min-w-0 flex-wrap items-center gap-1", className)}>
      <span className="sr-only">{t("agenda.tablesSpoken", { count: names.length })}</span>
      {names.map((name) => (
        <span
          key={name}
          className="rounded-md border bg-muted/60 px-1.5 py-px text-xs leading-5 font-medium whitespace-nowrap text-foreground"
        >
          {name}
        </span>
      ))}
    </span>
  );
}
