import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, Trash2Icon, UserCogIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/layout/page-header";
import { Pill, type PillTone } from "@/components/pill";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { api, type Invitation, type InvitationStatus, type Member } from "@/lib/api";
import { useDateTimeDisplay } from "@/lib/time-format";
import { errorMessage } from "@/lib/error-message";
import { t, useT } from "@/i18n";
import { AuditLog } from "./audit-log";
import { InviteDialog } from "./invite-dialog";
import { MakeCreatorButton, RoleSelect } from "./member-actions";
import { removalMessage } from "./removal-message";

const STATUS_TONE: Record<InvitationStatus, PillTone> = {
  pending: "info",
  redeemed: "success",
  revoked: "muted",
  expired: "warning",
};

function invitationDate(i: Invitation, displayDateTime: (iso: string) => string): string {
  if (i.status === "redeemed" && i.redeemedAt) return t("team.invitations.date.redeemed", { when: displayDateTime(i.redeemedAt) });
  if (i.status === "revoked" && i.revokedAt) return t("team.invitations.date.revoked", { when: displayDateTime(i.revokedAt) });
  return t(i.status === "pending" ? "team.invitations.date.expires" : "team.invitations.date.expired", {
    when: displayDateTime(i.expiresAt),
  });
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "?"
  );
}

export function TeamView({ venueId }: { venueId: string }) {
  const t = useT();
  const [inviteOpen, setInviteOpen] = useState(false);
  const members = useQuery({
    queryKey: ["members", venueId],
    queryFn: () => api.listMembers(venueId),
  });
  const invitations = useQuery({
    queryKey: ["invitations", venueId],
    queryFn: () => api.listInvitations(venueId),
  });
  const list = members.data?.members ?? [];
  const pending = (invitations.data?.invitations ?? []).filter((i) => i.status === "pending");

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("team.title")}
        description={t("team.description")}
        actions={
          <Button onClick={() => setInviteOpen(true)}>
            <PlusIcon className="size-4" /> {t("team.invite")}
          </Button>
        }
      />
      {members.data && (
        <p data-testid="team-summary" className="flex flex-wrap items-center gap-2 text-sm">
          <Pill tone="muted">{t("team.summary.people", { count: list.length })}</Pill>
          <Pill tone="muted">{t("team.summary.admins", { count: list.filter((m) => m.role === "admin").length })}</Pill>
          {pending.length > 0 && (
            <Pill tone="warning" dot>
              {t("team.summary.pending", { count: pending.length })}
            </Pill>
          )}
        </p>
      )}
      <MembersCard venueId={venueId} />
      <InvitationsCard venueId={venueId} />
      <AuditLog venueId={venueId} />
      <InviteDialog venueId={venueId} open={inviteOpen} onOpenChange={setInviteOpen} />
    </div>
  );
}

/** One member: who they are, and either what can be done with them or why nothing can. */
function MemberRow({
  venueId,
  member,
  isMe,
  onlyAdmin,
  onRemove,
}: {
  venueId: string;
  member: Member;
  isMe: boolean;
  onlyAdmin: boolean;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <li
            data-testid="team-member"
      className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-center gap-3 max-2xs:flex-col max-2xs:items-start max-2xs:gap-2">
        <Avatar size="lg">
          <AvatarFallback className="bg-accent text-sm font-semibold text-accent-foreground">
            {initials(member.name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2 font-medium max-xs:flex-wrap">
            <span className="truncate max-xs:break-words max-xs:whitespace-normal">{member.name}</span>
            {isMe && <Pill tone="muted">{t("team.members.you")}</Pill>}
          </div>
          <div className="truncate text-sm text-muted-foreground max-xs:break-all max-xs:whitespace-normal">{member.email}</div>
        </div>
      </div>
      {onlyAdmin ? (
        <div className="flex items-center gap-2 sm:max-w-xs sm:justify-end sm:text-right">
          <p data-testid="team-only-admin" className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{t("team.members.onlyAdmin")}</span> {t("team.members.onlyAdminHelp")}
          </p>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 max-2xs:flex-wrap sm:justify-end">
          <RoleSelect venueId={venueId} member={member} />
          <div className="flex gap-1">
            <MakeCreatorButton member={member} />
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("team.members.removeAria", { email: member.email })}
              onClick={onRemove}
            >
              <Trash2Icon className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function InvitationRow({ invitation, onRevoke }: { invitation: Invitation; onRevoke: () => void }) {
  const t = useT();
  const displayDateTime = useDateTimeDisplay();
  return (
    <li
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3"
    >
      <div className="min-w-0">
        <div className="truncate font-medium">{invitation.email ?? t("team.invitations.openLink")}</div>
        <div className="text-sm text-muted-foreground">
          {invitationDate(invitation, displayDateTime)}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Badge variant="secondary">{t(`common.role.${invitation.role}`)}</Badge>
        <Pill tone={STATUS_TONE[invitation.status]} dot>
          {t(`team.invitations.status.${invitation.status}`)}
        </Pill>
        {invitation.status === "pending" && (
          <Button variant="ghost" size="sm" onClick={onRevoke}>
            {t("team.invitations.revoke")}
          </Button>
        )}
      </div>
    </li>
  );
}

/** What a card shows under its title while its list loads, fails, is empty or is ready. */
function CardBody({
  pending,
  error,
  errorTitle,
  retrying,
  onRetry,
  empty,
  children,
}: {
  pending: boolean;
  error: unknown;
  errorTitle: string;
  retrying: boolean;
  onRetry: () => void;
  empty: ReactNode;
  children: ReactNode;
}) {
  // What follows the placeholder fades in where it stood.
  const arrival = useArrival(pending);
  if (pending) return <Skeleton className="h-24 w-full" />;
  if (error) return <LoadError compact title={errorTitle} error={error} retrying={retrying} onRetry={onRetry} className={arrival} />;
  return <div className={arrival}>{empty ?? children}</div>;
}

function MembersCard({ venueId }: { venueId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useQuery({
    queryKey: ["members", venueId],
    queryFn: () => api.listMembers(venueId),
  });
  const [target, setTarget] = useState<Member | null>(null);
  const members = data?.members ?? [];
  const me = useQuery({ queryKey: ["account"], queryFn: () => api.getAccount() }).data?.account.userId;
  // The engine refuses to remove or demote the last admin. The row says so instead of offering controls that fail.
  const adminCount = members.filter((m) => m.role === "admin").length;

  const remove = useMutation({
    mutationFn: (userId: string) => api.removeMember(venueId, userId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["members", venueId] });
      void queryClient.invalidateQueries({ queryKey: ["audit", venueId] });
      toast.success(removalMessage(res.revoked));
    },
    onError: (err) => toast.error(errorMessage(err, t("team.members.removeFailed"))),
    onSettled: () => setTarget(null),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("team.members.title")}</CardTitle>
        <CardDescription>{t("team.members.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <CardBody
          pending={isPending}
          error={isError && !data ? error : null}
          errorTitle={t("team.members.loadError")}
          retrying={isRefetching}
          onRetry={() => void refetch()}
          empty={
            members.length === 0 ? (
              <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                <UserCogIcon className="size-4" /> {t("team.members.empty")}
              </div>
            ) : null
          }
        >
          <ul className="-my-2 divide-y">
            {members.map((m) => (
              <MemberRow
                key={m.userId}
                venueId={venueId}
                member={m}
                isMe={m.userId === me}
                onlyAdmin={m.role === "admin" && adminCount === 1}
                onRemove={() => setTarget(m)}
              />
            ))}
          </ul>
        </CardBody>
        <details className="mt-4 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">{t("team.roles.title")}</summary>
          <dl className="mt-2 space-y-1 text-muted-foreground">
            {(["read", "write", "admin"] as const).map((role) => (
              <div key={role}>
                <dt className="inline font-medium text-foreground">{t(`common.role.${role}`)}: </dt>
                <dd className="inline">{t(`team.roles.${role}`)}</dd>
              </div>
            ))}
          </dl>
        </details>
      </CardContent>
      <Dialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("team.remove.title")}</DialogTitle>
            <DialogDescription>
              {t("team.remove.description", { email: target?.email ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => target && remove.mutate(target.userId)}
            >
              {t("common.remove")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function InvitationsCard({ venueId }: { venueId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useQuery({
    queryKey: ["invitations", venueId],
    queryFn: () => api.listInvitations(venueId),
  });
  const invitations = data?.invitations ?? [];
  const [revoking, setRevoking] = useState<Invitation | null>(null);

  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeInvitation(venueId, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["invitations", venueId] });
      toast.success(t("team.invitations.revoked"));
    },
    onError: (err) => toast.error(errorMessage(err, t("team.invitations.revokeFailed"))),
    onSettled: () => setRevoking(null),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("team.invitations.title")}</CardTitle>
        <CardDescription>
          {t("team.invitations.description")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <CardBody
          pending={isPending}
          error={isError && !data ? error : null}
          errorTitle={t("team.invitations.loadError")}
          retrying={isRefetching}
          onRetry={() => void refetch()}
          empty={invitations.length === 0 ? <div className="py-2 text-sm text-muted-foreground">{t("team.invitations.empty")}</div> : null}
        >
          <ul className="-my-2 divide-y">
            {invitations.map((i) => (
              <InvitationRow key={i.id} invitation={i} onRevoke={() => setRevoking(i)} />
            ))}
          </ul>
        </CardBody>
      </CardContent>
      <ConfirmDialog
        open={revoking !== null}
        title={revoking?.email ? t("team.revoke.titleEmail", { email: revoking.email }) : t("team.revoke.titleOpen")}
        description={t("team.revoke.description")}
        confirmLabel={t("team.revoke.confirm")}
        keepLabel={t("team.revoke.keep")}
        pending={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
        onClose={() => setRevoking(null)}
      />
    </Card>
  );
}
