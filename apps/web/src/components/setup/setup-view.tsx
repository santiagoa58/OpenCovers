import { ConfirmDialog } from "@/components/confirm-dialog";
import { errorMessage } from "@/lib/error-message";
import { useT, type MessageKey } from "@/i18n";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "cn";
import { Seats } from "@/components/form-parts";
import { canEditSetup } from "@/components/layout/navigation";
import { LayoutList } from "@/components/layouts/layout-list";
import { PageHeader } from "@/components/layout/page-header";
import { Pill } from "@/components/pill";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useServices } from "@/hooks/use-services";
import { useTables } from "@/hooks/use-tables";
import { api, type Service, type Table as TableInfo } from "@/lib/api";
import { formatDays } from "@/lib/weekdays";
import { ServiceFormDialog } from "./service-form-dialog";
import { RemoveTableDialog, tableInUse, type TableInUse } from "./remove-table-dialog";
import { TableFormDialog } from "./table-form-dialog";
import { VenueSettings } from "./venue-settings";
import { useTimeDisplay } from "@/lib/time-format";
import { BookingPolicyCard } from "./booking-policy-card";
import { FloorEditor } from "./floor-editor";
import { AppearanceSettings } from "./appearance-settings";
import { ANCHOR } from "./form-parts";
import { SettingsExtras } from "./settings-extras";
import { SETTINGS_INDEX } from "./settings-index";
import { SettingsSearch } from "./settings-search";
import { useVenues } from "@/hooks/use-venues";
import type { Role } from "@/lib/api";
import {
  placeForSection,
  readSectionParam,
  setSectionParam,
  subscribeSectionParam,
  type SettingsExtra,
  type SettingsTab,
} from "@/lib/settings-section";

interface Section {
  id: SettingsTab;
  label: MessageKey;
  description: MessageKey;
  adminOnly?: boolean;
}

/** In the order of `SETTINGS_TABS`: what a restaurant changes most comes first, what it rarely opens comes last. */
const SECTIONS: Section[] = [
  { id: "room", label: "setup.section.room.label", description: "setup.section.room.description" },
  { id: "venue", label: "setup.section.venue.label", description: "setup.section.venue.description" },
  { id: "appearance", label: "setup.section.appearance.label", description: "setup.section.appearance.description" },
  { id: "extras", label: "setup.section.extras.label", description: "setup.section.extras.description", adminOnly: true },
];

const tabId = (id: string) => `settings-tab-${id}`;

function SectionTabs({
  ref,
  sections,
  active,
  onSelect,
}: {
  ref?: React.Ref<HTMLDivElement>;
  sections: Section[];
  active: string;
  onSelect: (id: SettingsTab) => void;
}) {
  const t = useT();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  // The bar scrolls sideways on a narrow screen; keep the active tab in view, and in the middle where it can be, so
  // the faded edge that says "there is more" never lies over the tab that is selected.
  useEffect(() => {
    refs.current[active]?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [active]);

  // Where tabs are cut off by the edge of a phone, that edge fades out, so it reads as "there is more this way".
  // Without it, three tabs that happened to fit exactly hid that a fourth existed.
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const hiddenLeft = el.scrollLeft;
    const hiddenRight = el.scrollWidth - el.clientWidth - el.scrollLeft;
    const next = { left: hiddenLeft > 4, right: hiddenRight > 4 };
    setMore((now) => (now.left === next.left && now.right === next.right ? now : next));
  }, []);
  // Measured again when the tabs or their words change (another role, another language) and when the window does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `sections` and `t` are what change the width of the tabs
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, sections, t]);
  const fade = `linear-gradient(to right, ${more.left ? "transparent, black 2.5rem" : "black, black"}, ${more.right ? "black calc(100% - 2.5rem), transparent" : "black"})`;

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const last = sections.length - 1;
    const next =
      e.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : e.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    const id = sections[next].id;
    onSelect(id);
    refs.current[id]?.focus();
  };

  return (
    // Fixed under the top bar while the page scrolls. It lies above everything else that sticks in Settings (a
    // card's save bar is `z-[5]`), so a save bar reaching the top of the screen passes under the tabs, never over.
    <div
      ref={ref}
      data-testid="settings-tabs"
      className="sticky top-16 z-[6] -mx-4 border-b bg-background/95 px-4 backdrop-blur max-[18rem]:top-0 max-2xs:static sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
    >
      <div
        ref={list}
        role="tablist"
        aria-label={t("setup.nav")}
        onScroll={measure}
        className="flex gap-2 overflow-x-auto py-2 [scrollbar-width:none]"
        style={more.left || more.right ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
      >
        {sections.map((section, index) => {
          const selected = section.id === active;
          return (
            <button
              key={section.id}
              ref={(el) => {
                refs.current[section.id] = el;
              }}
              id={tabId(section.id)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`settings-${section.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelect(section.id)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={cn(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-sm max-sm:min-h-11 font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {t(section.label)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SettingsSection({
  section,
  hidden,
  children,
}: {
  section: Section;
  hidden?: boolean;
  children: React.ReactNode;
}) {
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

/**
 * Sections whose cards hold an edited form in local state. They are mounted the first time they are opened and then
 * kept mounted (hidden), so switching tabs never discards unsaved edits. The others are mounted only while open:
 * Appearance saves on the tap, Tables & hours saves through dialogs, and the floor layout keeps its unsaved draft in
 * a store of its own (`floor-draft.ts`), so it survives the tab being closed.
 */
const KEEP_MOUNTED = new Set<SettingsTab>(["venue", "extras"]);

/** Brings a part of Settings under the tabs and marks it for a moment, so the eye lands on what was asked for. */
function show(el: HTMLElement) {
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  el.scrollIntoView?.({ behavior: calm ? "auto" : "smooth", block: "start" });
  // The focus goes with it, so a keyboard or a screen reader continues from there and not from the search field.
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  // A ring that holds for a second and fades. A block with square corners borrows the cards' rounding while it shows.
  const ring = { outline: "3px solid color-mix(in oklab, var(--tint) 55%, transparent)", outlineOffset: "4px" };
  const round = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) > 0 ? {} : { borderRadius: "0.75rem" };
  el.animate?.(
    [{ ...ring, ...round }, { ...ring, ...round, offset: 0.6 }, { ...ring, ...round, outlineColor: "transparent" }],
    { duration: 1800, easing: "ease-out" },
  );
}

export function SetupView({ venueId, role }: { venueId: string; role?: Role }) {
  const t = useT();
  const isAdmin = role === "admin";
  // The engine refuses a table, a service or a layout from anyone but an admin, so the others get the lists to read.
  const canEdit = canEditSetup(role);
  const sections = SECTIONS.filter((s) => !s.adminOnly || isAdmin);
  const param = useSyncExternalStore(subscribeSectionParam, readSectionParam, () => null);
  // The address may name a tab, or something inside one (a row of Extras, or a tab of the screen as it used to be).
  const place = placeForSection(param);
  const active = sections.find((s) => s.id === place?.tab)?.id ?? sections[0].id;

  // Sections opened at least once (the first mount fires their data fetches).
  const [opened, setOpened] = useState<SettingsTab[]>([active]);
  if (!opened.includes(active)) setOpened([...opened, active]);

  // The element the search or a link asked for. It is on the page a moment later: its tab mounts, its row opens, its
  // card loads.
  const [wanted, setWanted] = useState<string | null>(place?.anchor ?? null);

  // The open rows of Extras. A link that names a row opens it; rows opened by hand stay as they are.
  const [extras, setExtras] = useState<SettingsExtra[]>(place?.extra ? [place.extra] : []);
  const [seenParam, setSeenParam] = useState(param);
  if (param !== seenParam) {
    setSeenParam(param);
    if (place?.extra && !extras.includes(place.extra)) setExtras([...extras, place.extra]);
    if (place?.anchor) setWanted(place.anchor);
  }

  const toggleExtra = (id: SettingsExtra, open: boolean) => {
    setExtras(open ? [...extras.filter((other) => other !== id), id] : extras.filter((other) => other !== id));
    // The address follows the row, so a reload or a shared link comes back to it.
    setSectionParam(open ? id : "extras");
  };

  useEffect(() => {
    if (!wanted) return;
    let tries = 0;
    const timer = setInterval(() => {
      const el = document.getElementById(wanted);
      const ready = el !== null && el.closest("[hidden]") === null;
      if (!ready && ++tries < 60) return;
      clearInterval(timer);
      if (ready) show(el);
      setWanted(null);
    }, 50);
    return () => clearInterval(timer);
  }, [wanted]);

  const reveal = (entry: { tab: SettingsTab; extra?: SettingsExtra; anchor: string }) => {
    if (entry.extra && !extras.includes(entry.extra)) setExtras([...extras, entry.extra]);
    setSectionParam(entry.extra ?? entry.tab, "push");
    setWanted(entry.anchor);
  };

  // A tab chosen from far down the page starts at its top. Without this it showed its middle, or nothing at all
  // when it was shorter than the one before. Near the top of the page nothing moves.
  const bar = useRef<HTMLDivElement>(null);
  const select = (id: SettingsTab) => {
    const panel = document.getElementById(`settings-${active}`);
    const scrolledIn = bar.current && panel && panel.getBoundingClientRect().top < bar.current.getBoundingClientRect().bottom;
    setSectionParam(id, "push");
    if (scrolledIn) requestAnimationFrame(() => document.getElementById(`settings-${id}`)?.scrollIntoView?.({ block: "start" }));
  };

  const entries = SETTINGS_INDEX.filter((entry) => sections.some((s) => s.id === entry.tab));
  const tabLabel = (tab: SettingsTab) => t(SECTIONS.find((s) => s.id === tab)?.label ?? "setup.title");

  const content = (id: SettingsTab): React.ReactNode => {
    switch (id) {
      case "room":
        return (
          <>
            {/* The two things a new venue needs first, tables and opening hours, come one after the other. The
                plan they are arranged on is a long editor, so it comes after both. */}
            {!canEdit && <p className="text-sm text-muted-foreground">{t("setup.room.adminOnly")}</p>}
            <TablesSection venueId={venueId} canEdit={canEdit} />
            <ServicesSection venueId={venueId} canEdit={canEdit} />
            <div id="settings-floor" className={cn("rounded-xl", ANCHOR)}>
              <FloorEditor venueId={venueId} readOnly={!canEdit} />
            </div>
            <LayoutList venueId={venueId} readOnly={role === "read"} />
          </>
        );
      case "venue":
        return (
          <>
            <BookingPolicyCard venueId={venueId} role={role} />
            <VenueSettings venueId={venueId} role={role} />
            <VenueIdentity venueId={venueId} />
          </>
        );
      case "appearance":
        return (
          <AppearanceSettings
            onOpenBookingPageColor={isAdmin ? () => reveal({ tab: "extras", extra: "online", anchor: "settings-online-color" }) : undefined}
          />
        );
      default:
        return <SettingsExtras venueId={venueId} open={extras} onToggle={toggleExtra} />;
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <PageHeader title={t("setup.title")} description={t("setup.description")} />
        <SettingsSearch entries={entries} tabLabel={tabLabel} onChoose={reveal} />
      </div>
      <SectionTabs ref={bar} sections={sections} active={active} onSelect={select} />
      {sections.map((section) => {
        const isActive = section.id === active;
        const mounted = isActive || (KEEP_MOUNTED.has(section.id) && opened.includes(section.id));
        return mounted ? (
          <SettingsSection key={section.id} section={section} hidden={!isActive}>
            {content(section.id)}
          </SettingsSection>
        ) : null;
      })}
    </div>
  );
}

/** The restaurant's name and time zone, to read: they are chosen when the restaurant is created and not changed here. */
function VenueIdentity({ venueId }: { venueId: string }) {
  const t = useT();
  const venue = useVenues().data?.venues.find((v) => v.id === venueId);
  if (!venue) return null;
  return (
    <Card id="settings-identity" className={ANCHOR}>
      <CardHeader>
        <CardTitle>{t("setup.identity.title")}</CardTitle>
        <CardDescription>{t("setup.identity.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("setup.form.name")}</dt>
            <dd className="font-medium break-words">{venue.name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("setup.identity.timeZone")}</dt>
            <dd className="font-medium break-words">{venue.timezone}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}

function RowActions({
  label,
  onEdit,
  onRemove,
}: {
  label: string;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <div className="ml-auto flex gap-1">
      <Button variant="ghost" size="icon" aria-label={t("setup.row.edit", { name: label })} onClick={onEdit}>
        <PencilIcon className="size-4" />
      </Button>
      <Button variant="ghost" size="icon" aria-label={t("setup.row.remove", { name: label })} onClick={onRemove}>
        <Trash2Icon className="size-4" />
      </Button>
    </div>
  );
}

function TablesSection({ venueId, canEdit }: { venueId: string; canEdit: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useTables(venueId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TableInfo | null>(null);
  const [removing, setRemoving] = useState<TableInfo | null>(null);
  const [inUse, setInUse] = useState<TableInUse | null>(null);
  // Extra tables belong to the floor layouts, not to the normal plan.
  const tables = (data?.tables ?? []).filter((table) => !table.layoutOnly);

  const refreshTables = () => {
    for (const key of ["tables", "availability", "floor", "table-availability", "layouts"]) {
      void queryClient.invalidateQueries({ queryKey: [key, venueId] });
    }
  };

  // A table keeps its id, so the one put back is the same table: its name, seats, area, shape and place on the plan.
  const restore = async (table: TableInfo) => {
    try {
      await api.upsertTable(venueId, { id: table.id, name: table.name, seats: table.seats, zone: table.zone, shape: table.shape });
      await api.updateTableLayout(venueId, table.id, { x: table.posX, y: table.posY, rotation: table.rotation });
      toast.success(t("undo.tableRestored", { name: table.name }));
    } catch (err) {
      toast.error(errorMessage(err, t("undo.failed")));
    } finally {
      refreshTables();
    }
  };

  const remove = useMutation({
    mutationFn: (table: TableInfo) => api.deleteTable(venueId, table.id),
    onSuccess: (_answer, table) => {
      refreshTables();
      setRemoving(null);
      toast.success(t("undo.tableDeleted", { name: table.name }), {
        action: { label: t("common.undo"), onClick: () => void restore(table) },
      });
    },
    onError: (err) => {
      // Reservations still hold the table: the dialog stays open and says which, so staff know what to move.
      const held = tableInUse(err);
      if (held) return setInUse(held);
      setRemoving(null);
      toast.error(errorMessage(err, t("setup.removeFailed")));
    },
  });

  // One group per area, in the order the areas first appear, the tables of each by name.
  const byArea = new Map<string, typeof tables>();
  for (const tb of tables) byArea.set(tb.zone ?? "", [...(byArea.get(tb.zone ?? "") ?? []), tb]);
  const areas = [...byArea.entries()].map(
    ([zone, list]) => [zone, [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))] as const,
  );

  return (
    <Card id="settings-tables" className={ANCHOR}>
      <CardHeader className="flex items-center justify-between gap-4 max-xs:flex-col max-xs:items-start">
        <div>
          <CardTitle>{t("setup.tables.title")}</CardTitle>
          <CardDescription>{t("setup.tables.description")}</CardDescription>
        </div>
        {canEdit && (
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <PlusIcon className="size-4" /> {t("setup.tables.add")}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : isError && !data ? (
          <LoadError compact what={t("setup.tables.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
        ) : tables.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("setup.tables.empty")}</p>
        ) : (
          <div className="space-y-5">
            {areas.map(([zone, list]) => (
              <section key={zone} data-testid="setup-table-area" aria-label={zone || t("setup.tables.noZone")}>
                <h4 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-semibold">{zone || t("setup.tables.noZone")}</span>
                  <span className="text-muted-foreground">
                    {t("setup.tables.areaSummary", {
                      tables: t("setup.tables.count", { count: list.length }),
                      seats: t("common.seats", { count: list.reduce((sum, tb) => sum + tb.seats, 0) }),
                    })}
                  </span>
                </h4>
                <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {list.map((tb) => (
                    <li
                      key={tb.id}
                      className={cn("flex items-center justify-between gap-2 rounded-lg border bg-background pl-3 max-2xs:flex-wrap", canEdit ? "py-1.5 pr-1" : "py-2.5 pr-3")}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="truncate font-medium">{tb.name}</span>
                        <Seats count={tb.seats} className="text-sm text-muted-foreground" />
                      </div>
                      {canEdit && (
                        <RowActions
                          label={tb.name}
                          onEdit={() => {
                            setEditing(tb);
                            setOpen(true);
                          }}
                          onRemove={() => {
                            setInUse(null);
                            setRemoving(tb);
                          }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </CardContent>
      <RemoveTableDialog
        open={removing !== null}
        name={removing?.name}
        inUse={inUse}
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
        onClose={() => setRemoving(null)}
      />
      <TableFormDialog
        venueId={venueId}
        open={open}
        onOpenChange={setOpen}
        initial={editing}
      />
    </Card>
  );
}

function ServicesSection({ venueId, canEdit }: { venueId: string; canEdit: boolean }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useServices(venueId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Service | null>(null);
  const [removing, setRemoving] = useState<Service | null>(null);
  const services = data?.services ?? [];

  const refreshServices = () => {
    for (const key of ["services", "availability", "pacing"]) {
      void queryClient.invalidateQueries({ queryKey: [key, venueId] });
    }
  };

  // The service goes back as the list gave it, party limits included, so nothing of it is lost.
  const restore = async (service: Service) => {
    try {
      await api.upsertService(venueId, service);
      toast.success(t("undo.serviceRestored", { name: service.name }));
    } catch (err) {
      toast.error(errorMessage(err, t("undo.failed")));
    } finally {
      refreshServices();
    }
  };

  const remove = useMutation({
    mutationFn: (service: Service) => api.deleteService(venueId, service.name),
    onSuccess: (_answer, service) => {
      refreshServices();
      toast.success(t("undo.serviceDeleted", { name: service.name }), {
        action: { label: t("common.undo"), onClick: () => void restore(service) },
      });
    },
    onError: (err) => toast.error(errorMessage(err, t("setup.removeFailed"))),
    onSettled: () => setRemoving(null),
  });

  return (
    <Card id="settings-services" className={ANCHOR}>
      <CardHeader className="flex items-center justify-between gap-4 max-xs:flex-col max-xs:items-start">
        <div>
          <CardTitle>{t("setup.services.title")}</CardTitle>
          <CardDescription>{t("setup.services.description")}</CardDescription>
        </div>
        {canEdit && (
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <PlusIcon className="size-4" /> {t("setup.services.add")}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : isError && !data ? (
          <LoadError compact what={t("setup.services.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
        ) : services.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t(canEdit ? "setup.services.empty" : "layout.hours.none.ask")}</p>
        ) : (
          <ul className="-my-2 divide-y">
            {services.map((sv) => (
              <li key={sv.name} className="flex items-center justify-between gap-3 py-3 max-xs:flex-wrap">
                <div className="min-w-0">
                  <div className="truncate font-medium first-letter:uppercase">{sv.name}</div>
                  <div className="text-sm text-muted-foreground">{formatDays(sv.days)}</div>
                </div>
                <div className="flex items-center gap-2 max-xs:w-full max-xs:justify-between">
                  <Pill tone="info">
                    {displayTime(sv.openStart)}–{displayTime(sv.openEnd)}
                  </Pill>
                  {canEdit && (
                    <RowActions
                      label={sv.name}
                      onEdit={() => {
                        setEditing(sv);
                        setOpen(true);
                      }}
                      onRemove={() => setRemoving(sv)}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={removing !== null}
        title={removing ? t("setup.services.confirmTitle", { name: removing.name }) : t("setup.services.confirmTitleFallback")}
        description={t("setup.services.confirmDescription")}
        confirmLabel={t("setup.services.confirmLabel")}
        keepLabel={t("setup.services.keepLabel")}
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
        onClose={() => setRemoving(null)}
      />
      <ServiceFormDialog
        venueId={venueId}
        open={open}
        onOpenChange={setOpen}
        initial={editing}
      />
    </Card>
  );
}
