import type { ReactNode } from "react";
import { LayoutGridIcon, UsersIcon } from "lucide-react";
import { cn } from "cn";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n";

export type FloorPane = "room" | "guests";

/**
 * The room and the guest list: side by side on a wide screen, one at a time on a narrow one, where a switch keeps
 * them one tap apart instead of a long scroll.
 */
export function FloorPanes({
  pane,
  onPane,
  inService,
  room,
  guests,
}: {
  pane: FloorPane;
  onPane: (pane: FloorPane) => void;
  /** The parties the guest list shows, counted on its side of the switch. */
  inService: number;
  room: ReactNode;
  guests: ReactNode;
}) {
  const t = useT();
  return (
    <>
      {/* One column when the screen is narrow: a switch keeps the room and the guest list one tap apart instead of a long scroll. */}
      <SegmentedControl
        fill
        label={t("floor.pane.label")}
        data-testid="floor-pane-switch"
        value={pane}
        onChange={onPane}
        options={[
          { value: "room", label: t("floor.pane.room"), icon: LayoutGridIcon },
          { value: "guests", label: t("floor.pane.guests"), icon: UsersIcon, count: { value: inService, label: t("floor.pane.parties", { count: inService }) } },
        ]}
        // It stays in reach while the room scrolls under it, so it is solid where the plain one is a wash.
        className="sticky top-[4.25rem] z-[6] bg-card/95 shadow-sm backdrop-blur max-[18rem]:top-1 max-2xs:static @5xl:hidden print:hidden"
      />

      <div className="grid items-start gap-6 @5xl:grid-cols-[minmax(0,1fr)_21rem] print:block">
        <div className={cn("min-w-0", pane !== "room" && "@max-5xl:hidden print:block")}>{room}</div>

        <div
          className={cn(
            "min-w-0 @5xl:sticky @5xl:top-20 @5xl:max-h-[calc(100dvh-6rem)] @5xl:[&>aside]:max-h-[calc(100dvh-6rem)]",
            pane !== "guests" && "@max-5xl:hidden",
          )}
        >
          {guests}
        </div>
      </div>
    </>
  );
}
