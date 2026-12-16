import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "@/i18n";
import { cn } from "cn";
import { Pill } from "@/components/pill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/**
 * For a part of Settings that a link or the search scrolls to: room above it, so it stops below the top bar and the
 * tabs instead of under them, and no outline of the browser's when the focus is moved there (the search marks the
 * place with a ring of its own that fades).
 */
export const ANCHOR = "scroll-mt-36 outline-none";

/** A titled block inside a settings card, with one line saying what it is for. */
export function Group({
  id,
  title,
  description,
  children,
}: {
  /** Lets a link or the search of Settings scroll to this block. */
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={cn("space-y-3", id && ANCHOR)}>
      <div>
        <h3 className="font-display text-lg">{title}</h3>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * The frame of a settings card: a title, one line under it, an action beside them, and the body. A row of the Extras
 * tab already shows the title and draws the frame, so there (`embedded`) the card gives only its action and body.
 */
export function SettingsCard({
  id,
  title,
  description,
  action,
  embedded = false,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  embedded?: boolean;
  children: ReactNode;
}) {
  if (embedded) {
    return (
      <div className="space-y-6">
        {action && <div className="flex justify-end">{action}</div>}
        {children}
      </div>
    );
  }
  return (
    <Card id={id} className={id ? ANCHOR : undefined}>
      <CardHeader className={action ? "flex items-center justify-between gap-4 max-xs:flex-col max-xs:items-start" : undefined}>
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent className="space-y-6">{children}</CardContent>
    </Card>
  );
}

/** A switch with its state in words. `live` is what is saved, `checked` is what the form says now. */
export function StatusPanel({
  id,
  label,
  description,
  live,
  checked,
  onCheckedChange,
  onLabel,
  offLabel,
  disabled,
}: {
  id: string;
  label: string;
  description: string;
  live: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  onLabel?: string;
  offLabel?: string;
  disabled?: boolean;
}) {
  const t = useT();
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 rounded-xl border p-4 transition-colors",
        checked && "border-transparent bg-success-soft",
      )}
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={id}>{label}</Label>
          <Pill tone={live ? "success" : "muted"} dot>
            {live ? (onLabel ?? t("setup.status.live")) : (offLabel ?? t("setup.status.off"))}
          </Pill>
        </div>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
    </div>
  );
}

/**
 * Save button fixed to the bottom of a long card, so it is reachable without scrolling back up. On a phone and a
 * tablet it stops above the bottom bar, which would otherwise lie over it and take the tap. It stays below the tabs
 * of Settings (see `SectionTabs`), which it meets when its card is almost scrolled away.
 */
export function SaveBar({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="sticky bottom-0 z-[5] -mx-6 -mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-b-xl border-t bg-card/95 px-6 py-3 backdrop-blur max-lg:bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] max-2xs:-mx-4 max-2xs:px-4">
      {children}
      {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
    </div>
  );
}

/**
 * Calls `apply` when the saved value first arrives and each time it really changes. A refetch, or another card
 * saving a different part of the same record, brings the same value again: that must not wipe what is being typed.
 */
export function useSavedValue<T>(saved: T | undefined, apply: (saved: T) => void): void {
  const key = saved === undefined ? null : JSON.stringify(saved);
  const applied = useRef<string | null>(null);
  const latest = useRef({ saved, apply });
  latest.current = { saved, apply };
  useEffect(() => {
    if (key === null || key === applied.current) return;
    applied.current = key;
    const now = latest.current;
    if (now.saved !== undefined) now.apply(now.saved);
  }, [key]);
}
