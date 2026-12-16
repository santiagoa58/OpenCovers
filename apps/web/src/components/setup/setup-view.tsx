import { ConfirmDialog } from "@/components/confirm-dialog";
import { errorMessage } from "@/lib/error-message";
import { useT, type MessageKey } from "@/i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PencilIcon, PlusIcon, Trash2Icon, UsersIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "cn";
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
import { TableFormDialog } from "./table-form-dialog";
import { VenueSettings } from "./venue-settings";
import { TimeFormatSettings } from "./time-format-settings";
import { useTimeDisplay } from "@/lib/time-format";
import { BookingPolicyCard } from "./booking-policy-card";
import { PublicProfileCard } from "./public-profile-card";
import { OnlineBookingCard } from "./online-booking-card";
import { ApiKeysCard } from "./api-keys-card";
import { FloorEditor } from "./floor-editor";
import type { Role } from "@/lib/api";
import { readSectionParam, setSectionParam, subscribeSectionParam } from "@/lib/settings-section";

interface Section {
  id: string;
  label: MessageKey;
  description: MessageKey;
  adminOnly?: boolean;
}

const SECTIONS: Section[] = [
  { id: "venue", label: "setup.section.venue.label", description: "setup.section.venue.description" },
  {
    id: "online",
    label: "setup.section.online.label",
    description: "setup.section.online.description",
    adminOnly: true,
  },
  { id: "room", label: "setup.section.room.label", description: "setup.section.room.description" },
  {
    id: "developers",
    label: "setup.section.developers.label",
    description: "setup.section.developers.description",
    adminOnly: true,
  },
];

const tabId = (id: string) => `settings-tab-${id}`;

function SectionTabs({
  sections,
  active,
  onSelect,
}: {
  sections: Section[];
  active: string;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  // The bar scrolls sideways on a narrow screen; keep the active tab in view.
  useEffect(() => {
    refs.current[active]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [active]);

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
    <div className="sticky top-16 z-[5] -mx-4 border-b bg-background/95 px-4 backdrop-blur max-[18rem]:top-0 max-2xs:static sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div role="tablist" aria-label={t("setup.nav")} className="flex gap-2 overflow-x-auto py-2">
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
      className="scroll-mt-32 space-y-4"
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
 * kept mounted (hidden), so switching tabs never discards unsaved edits. The others (Tables & hours, Developers) save
 * each change at once through dialogs and mutations, so they are mounted only while open.
 */
const KEEP_MOUNTED = new Set(["venue", "online"]);

export function SetupView({ venueId, role }: { venueId: string; role?: Role }) {
  const t = useT();
  const isAdmin = role === "admin";
  const sections = SECTIONS.filter((s) => !s.adminOnly || isAdmin);
  const param = useSyncExternalStore(subscribeSectionParam, readSectionParam, () => null);
  const active = sections.find((s) => s.id === param)?.id ?? sections[0].id;

  // Sections opened at least once (the first mount fires their data fetches).
  const [opened, setOpened] = useState<string[]>([active]);
  if (!opened.includes(active)) setOpened([...opened, active]);

  const content = (id: string): React.ReactNode => {
    switch (id) {
      case "venue":
        return (
          <>
            <VenueSettings venueId={venueId} role={role} />
            <BookingPolicyCard venueId={venueId} role={role} />
            <TimeFormatSettings />
          </>
        );
      case "online":
        return (
          <>
            <OnlineBookingCard venueId={venueId} />
            <PublicProfileCard venueId={venueId} />
          </>
        );
      case "room":
        return (
          <>
            {/* The two things a new venue needs first, tables and opening hours, come one after the other. The
                plan they are arranged on is a long editor, so it comes after both. */}
            <TablesSection venueId={venueId} />
            <ServicesSection venueId={venueId} />
            <FloorEditor venueId={venueId} />
          </>
        );
      default:
        return <ApiKeysCard venueId={venueId} />;
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t("setup.title")} description={t("setup.description")} />
      <SectionTabs sections={sections} active={active} onSelect={(id) => setSectionParam(id, "push")} />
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

function TablesSection({ venueId }: { venueId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useTables(venueId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TableInfo | null>(null);
  const [removing, setRemoving] = useState<TableInfo | null>(null);
  const tables = data?.tables ?? [];

  const refreshTables = () => {
    for (const key of ["tables", "availability", "floor", "table-availability"]) {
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
      toast.success(t("undo.tableDeleted", { name: table.name }), {
        action: { label: t("common.undo"), onClick: () => void restore(table) },
      });
    },
    onError: (err) => toast.error(errorMessage(err, t("setup.removeFailed"))),
    onSettled: () => setRemoving(null),
  });

  // One group per area, in the order the areas first appear, the tables of each by name.
  const byArea = new Map<string, typeof tables>();
  for (const tb of tables) byArea.set(tb.zone ?? "", [...(byArea.get(tb.zone ?? "") ?? []), tb]);
  const areas = [...byArea.entries()].map(
    ([zone, list]) => [zone, [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))] as const,
  );

  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-4 max-xs:flex-col max-xs:items-start">
        <div>
          <CardTitle>{t("setup.tables.title")}</CardTitle>
          <CardDescription>{t("setup.tables.description")}</CardDescription>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <PlusIcon className="size-4" /> {t("setup.tables.add")}
        </Button>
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
                    <li key={tb.id} className="flex items-center justify-between gap-2 rounded-lg border bg-background py-1.5 pr-1 pl-3 max-2xs:flex-wrap">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="truncate font-medium">{tb.name}</span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground tabular-nums">
                          <UsersIcon className="size-4" aria-hidden="true" />
                          <span aria-hidden="true">{tb.seats}</span>
                          <span className="sr-only">{t("common.seats", { count: tb.seats })}</span>
                        </span>
                      </div>
                      <RowActions
                        label={tb.name}
                        onEdit={() => {
                          setEditing(tb);
                          setOpen(true);
                        }}
                        onRemove={() => setRemoving(tb)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </CardContent>
      <ConfirmDialog
        open={removing !== null}
        title={removing ? t("setup.tables.confirmTitle", { name: removing.name }) : t("setup.tables.confirmTitleFallback")}
        description={t("setup.tables.confirmDescription")}
        confirmLabel={t("setup.tables.confirmLabel")}
        keepLabel={t("setup.tables.keepLabel")}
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

function ServicesSection({ venueId }: { venueId: string }) {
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
    <Card id="settings-services" className="scroll-mt-32">
      <CardHeader className="flex items-center justify-between gap-4 max-xs:flex-col max-xs:items-start">
        <div>
          <CardTitle>{t("setup.services.title")}</CardTitle>
          <CardDescription>{t("setup.services.description")}</CardDescription>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <PlusIcon className="size-4" /> {t("setup.services.add")}
        </Button>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : isError && !data ? (
          <LoadError compact what={t("setup.services.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
        ) : services.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("setup.services.empty")}</p>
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
                  <RowActions
                    label={sv.name}
                    onEdit={() => {
                      setEditing(sv);
                      setOpen(true);
                    }}
                    onRemove={() => setRemoving(sv)}
                  />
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
