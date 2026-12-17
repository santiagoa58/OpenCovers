import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { ANCHOR } from "./form-anchor";
import { SaveBar } from "./form-parts";
import { Card, CardContent } from "@/components/ui/card";
import type { Role, VenueConfig } from "@/lib/api";
import { ConfigGate } from "./config-gate";
import { useVenueRules } from "./use-venue-rules";
import { OverbookingGroup, RulesGroup } from "./venue-rule-groups";

function VenueRulesForm({ venueId, role, config }: { venueId: string; role?: Role; config: VenueConfig }) {
  const t = useT();
  const { form, change, save } = useVenueRules(venueId, config);
  // Only an admin can save these, so anyone else reads them and is told so, instead of meeting an error on Save.
  const canEdit = role === undefined || role === "admin";
  return (
    <>
      <RulesGroup form={form} change={change} disabled={!canEdit} />
      <OverbookingGroup form={form} change={change} disabled={!canEdit} />
      {canEdit ? (
        <SaveBar hint={t("setup.venue.saveHint")}>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? t("common.saving") : t("setup.venue.save")}
          </Button>
        </SaveBar>
      ) : (
        <p className="text-sm text-muted-foreground">{t("setup.policy.adminOnly")}</p>
      )}
    </>
  );
}

/** Booking rules and overbooking: how long a table is held, how far apart booking times are, and the limits around them. */
export function VenueSettings({ venueId, role }: { venueId: string; role?: Role }) {
  const t = useT();
  return (
    <Card id="settings-venue-rules" className={ANCHOR}>
      {/* Each group below has its own title; a card title on top of them was a third heading in a row. */}
      <h3 className="sr-only">{t("setup.venue.title")}</h3>
      <CardContent className="space-y-6">
        <ConfigGate venueId={venueId} what={t("setup.venue.loadWhat")}>
          {(config) => <VenueRulesForm venueId={venueId} role={role} config={config} />}
        </ConfigGate>
      </CardContent>
    </Card>
  );
}
