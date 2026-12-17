import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "@/lib/toast";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type Role } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { inviteLink } from "@/lib/invite-link";
import { useT, type MessageKey } from "@/i18n";

interface InviteValues {
  role: Role;
  email: string;
}

/** A code with the button that copies it, and the tick that shows it was copied. */
function CopyRow({
  label,
  text,
  copyLabel,
  copiedMessage,
  linkTestId,
}: {
  label: string;
  text: string;
  copyLabel: string;
  copiedMessage: MessageKey;
  linkTestId?: string;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success(t(copiedMessage));
  }

  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <div className="flex items-start gap-2">
        <code data-testid={linkTestId} className="flex-1 break-all rounded-md bg-muted px-3 py-2 text-sm">
          {text}
        </code>
        <Button variant="outline" size="icon" aria-label={copyLabel} onClick={copy}>
          {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
        </Button>
      </div>
    </div>
  );
}

/** What shows once the invitation exists: its link and its code, which are not shown again. */
function InviteCreated({ token, onDone }: { token: string; onDone: () => void }) {
  const t = useT();
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t("team.invite.shownOnce")}
      </p>
      <CopyRow
        label={t("team.invite.linkLabel")}
        text={inviteLink(token)}
        copyLabel={t("team.invite.copyLink")}
        copiedMessage="team.invite.linkCopied"
        linkTestId="invite-link"
      />
      <CopyRow
        label={t("team.invite.tokenLabel")}
        text={token}
        copyLabel={t("team.invite.copyToken")}
        copiedMessage="team.invite.tokenCopied"
      />
      <DialogFooter>
        <Button onClick={onDone}>{t("common.done")}</Button>
      </DialogFooter>
    </div>
  );
}

function InviteForm({
  venueId,
  onCreated,
  onCancel,
}: {
  venueId: string;
  onCreated: (token: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<InviteValues>({ defaultValues: { role: "read", email: "" } });

  async function onSubmit(values: InviteValues) {
    const email = values.email.trim();
    try {
      const { invitation } = await api.createInvitation(venueId, {
        role: values.role,
        ...(email ? { email } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: ["invitations", venueId] });
      onCreated(invitation.token);
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to the button, until the next try.
      setError("root", { message: errorMessage(err, t("team.invite.failed")) }); // i18n-ok
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">{t("team.invite.roleLabel")}</legend>
        {(["read", "write", "admin"] as const).map((role) => (
          <label
            key={role}
            className="flex cursor-pointer items-start gap-3 rounded-lg border bg-background p-3 transition-colors has-checked:border-tint has-checked:bg-primary/5 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
          >
            <input type="radio" value={role} {...register("role")} className="mt-0.5 size-4 accent-primary" />
            <span className="min-w-0 text-sm">
              <span className="block font-medium">{t(`common.role.${role}`)}</span>
              <span className="block text-muted-foreground">{t(`team.invite.role.${role}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor="invite-email">{t("team.invite.emailLabel")}</Label>
        <Input
          id="invite-email"
          type="email"
          placeholder={t("team.invite.emailPlaceholder")}
          {...register("email")}
        />
        <p className="text-sm text-muted-foreground">
          {t("team.invite.emailHint")}
        </p>
      </div>

      {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t("team.invite.submitting") : t("team.invite.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function InviteDialog({
  venueId,
  open,
  onOpenChange,
}: {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    if (open) setToken(null);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("team.invite.title")}</DialogTitle>
          <DialogDescription>
            {t("team.invite.description")}
          </DialogDescription>
        </DialogHeader>

        {token ? (
          <InviteCreated token={token} onDone={() => onOpenChange(false)} />
        ) : (
          <InviteForm venueId={venueId} onCreated={setToken} onCancel={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
