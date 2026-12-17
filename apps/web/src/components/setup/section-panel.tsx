import type { ReactNode } from "react";
import { cn } from "cn";
import { useT } from "@/i18n";
import { ANCHOR } from "./form-anchor";
import { tabId, type Section } from "./settings-sections";

export function SettingsSection({ section, hidden, children }: { section: Section; hidden?: boolean; children: ReactNode }) {
  const t = useT();
  return (
    <section
      id={`settings-${section.id}`}
      role="tabpanel"
      aria-labelledby={tabId(section.id)}
      hidden={hidden}
      className={cn("space-y-4", ANCHOR)}
    >
      {/* The selected tab already names the section, so the heading is for screen readers and one line says what is here. */}
      <div>
        <h2 className="sr-only">{t(section.label)}</h2>
        <p className="text-sm text-muted-foreground">{t(section.description)}</p>
      </div>
      <div className="space-y-6">{children}</div>
    </section>
  );
}
