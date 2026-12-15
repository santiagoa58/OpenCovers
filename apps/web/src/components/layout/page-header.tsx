import type { ReactNode } from "react";

/** Title block shared by the views: display title, a line of context and the view's actions. */
export function PageHeader({
  title,
  description,
  actions,
  inline = false,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Keep the actions beside the title on a phone too, for a view with one or two small ones. */
  inline?: boolean;
}) {
  return (
    <div
      className={
        inline
          ? "flex items-end justify-between gap-3"
          : "flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4"
      }
    >
      <div className="min-w-0">
        <h1 className="font-display text-3xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
