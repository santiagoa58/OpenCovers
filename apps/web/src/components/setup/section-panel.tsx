import type { ReactNode } from "react";
import { cn } from "cn";
import { TabsContent } from "@/components/ui/tabs";
import { useT } from "@/i18n";
import { ANCHOR } from "./form-anchor";
import { tabId, type Section } from "./settings-sections";

/**
 * The panel of one tab of Settings. It is mounted by `SetupView` only while it is wanted, and kept on the page,
 * hidden, while it holds unsaved edits; `hidden` says which, since a mounted Radix panel would otherwise show.
 */
export function SettingsSection({ section, hidden, children }: { section: Section; hidden?: boolean; children: ReactNode }) {
  const t = useT();
  return (
    <TabsContent
      value={section.id}
      forceMount
      id={`settings-${section.id}`}
      aria-labelledby={tabId(section.id)}
      hidden={hidden}
      className={cn("space-y-4 rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50", ANCHOR)}
    >
      {/* The selected tab already names the section, so the heading is for screen readers and one line says what is here. */}
      <div>
        <h2 className="sr-only">{t(section.label)}</h2>
        <p className="text-sm text-muted-foreground">{t(section.description)}</p>
      </div>
      <div className="space-y-6">{children}</div>
    </TabsContent>
  );
}
