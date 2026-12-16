import type { ReactNode } from "react";
import { ChevronDownIcon, CodeIcon, GlobeIcon, MailIcon, SearchIcon, WaypointsIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Pill } from "@/components/pill";
import { useT, type MessageKey } from "@/i18n";
import type { SettingsExtra } from "@/lib/settings-section";
import { ANCHOR } from "./form-anchor";
import type { ExtraStatus } from "./use-extras-status";

const ROWS: Record<SettingsExtra, { icon: LucideIcon; title: MessageKey; description: MessageKey }> = {
  online: { icon: GlobeIcon, title: "setup.extras.online.title", description: "setup.extras.online.description" },
  email: { icon: MailIcon, title: "setup.extras.email.title", description: "setup.extras.email.description" },
  profile: { icon: SearchIcon, title: "setup.extras.profile.title", description: "setup.extras.profile.description" },
  outside: { icon: WaypointsIcon, title: "setup.extras.outside.title", description: "setup.extras.outside.description" },
  developers: { icon: CodeIcon, title: "setup.extras.developers.title", description: "setup.extras.developers.description" },
};

/** The closed row of an extra: what it is for and whether it is on. Its button opens and closes the form below. */
function ExtraToggle({ id, isOpen, status, onToggle }: { id: SettingsExtra; isOpen: boolean; status: ExtraStatus | null; onToggle: () => void }) {
  const t = useT();
  const row = ROWS[id];
  return (
    <h3>
      <button
        type="button"
        id={`settings-${id}-toggle`}
        aria-expanded={isOpen}
        aria-controls={`settings-${id}-body`}
        onClick={onToggle}
        className={cn(
          "flex w-full items-center gap-3 px-6 py-4 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset max-2xs:px-4",
          "[li:first-child_&]:rounded-t-xl",
          !isOpen && "[li:last-child_&]:rounded-b-xl",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-full transition-colors max-2xs:hidden",
            isOpen ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          <row.icon className="size-4.5" />
        </span>
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{t(row.title)}</span>
            {status && (
              <Pill tone={status.tone} dot={status.tone === "success"}>
                {status.label}
              </Pill>
            )}
          </span>
          <span className="block text-sm text-muted-foreground">{t(row.description)}</span>
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-200", isOpen && "rotate-180")}
        />
      </button>
    </h3>
  );
}

/** One row of Extras. `children` is its form, given once the row has been opened. */
export function ExtraRow({
  id,
  isOpen,
  status,
  onToggle,
  children,
}: {
  id: SettingsExtra;
  isOpen: boolean;
  status: ExtraStatus | null;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <li id={`settings-${id}`} className={cn("first:rounded-t-xl last:rounded-b-xl", ANCHOR)}>
      <ExtraToggle id={id} isOpen={isOpen} status={status} onToggle={() => onToggle(!isOpen)} />
      {children !== null && (
        // biome-ignore lint/a11y/useSemanticElements: the panel of a disclosure, named by its button; a section element would need the same attributes
        <div
          id={`settings-${id}-body`}
          role="region"
          aria-labelledby={`settings-${id}-toggle`}
          hidden={!isOpen}
          className="animate-in px-6 pt-2 pb-6 duration-200 fade-in-0 slide-in-from-top-1 max-2xs:px-4"
        >
          {children}
        </div>
      )}
    </li>
  );
}
