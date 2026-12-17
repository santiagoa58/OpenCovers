import { CopyIcon, ExternalLinkIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n";
import { embedSnippet, scriptSnippet, widgetOrigin } from "@/lib/online-booking";
import { ANCHOR } from "./form-anchor";
import { FieldMessage } from "@/components/form-parts";

/** A translated sentence with `{name}` spots filled by elements (the `<code>` words that stay as they are). */
function withCode(text: string, parts: Record<string, string>) {
  let offset = 0;
  return text.split(/(\{\w+\})/).map((piece) => {
    const start = offset;
    offset += piece.length;
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    return name && name in parts ? <code key={start} translate="no" className="break-all">{parts[name]}</code> : piece;
  });
}


async function copyText(text: string, done: string, failed: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error(failed);
  }
}

function BookingLink({ link }: { link: string }) {
  const t = useT();
  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-4" data-testid="booking-link">
      <div className="space-y-1">
        <p className="text-sm font-medium">{t("onlinebooking.link.label")}</p>
        <p className="font-mono text-sm break-all text-muted-foreground">{link}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href={link} target="_blank" rel="noreferrer">
            <ExternalLinkIcon aria-hidden="true" className="size-4" />
            {t("onlinebooking.link.open")}
          </a>
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void copyText(link, t("onlinebooking.link.copied"), t("onlinebooking.copyFailed"))}
        >
          <CopyIcon aria-hidden="true" className="size-4" />
          {t("onlinebooking.link.copy")}
        </Button>
      </div>
    </div>
  );
}

function BookingKey({ bookingKey }: { bookingKey: string | null }) {
  const t = useT();
  if (!bookingKey) return <p className="text-sm text-muted-foreground">{t("onlinebooking.key.none")}</p>;
  return (
    <div className="space-y-2">
      <Label htmlFor="ob-key">{t("onlinebooking.key.label")}</Label>
      <div className="flex gap-2">
        <Input id="ob-key" readOnly translate="no" value={bookingKey} className="font-mono" />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("onlinebooking.key.copyAria")}
          onClick={() => void copyText(bookingKey, t("onlinebooking.key.copied"), t("onlinebooking.copyFailed"))}
        >
          <CopyIcon className="size-4" />
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t("onlinebooking.key.help")}</p>
    </div>
  );
}

/** Code to paste into a site: read-only, with a button that copies it. */
function CopyableCode({ id, label, copyLabel, rows, value, invalid }: {
  id: string;
  label: string;
  copyLabel: string;
  rows: number;
  value: string;
  invalid: boolean;
}) {
  const t = useT();
  return (
    <>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Textarea id={id} readOnly translate="no" spellCheck={false} rows={rows} value={value} aria-invalid={invalid} className="font-mono" />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={copyLabel}
          disabled={invalid}
          onClick={() => void copyText(value, t("onlinebooking.embedCopied"), t("onlinebooking.copyFailed"))}
        >
          <CopyIcon className="size-4" />
        </Button>
      </div>
    </>
  );
}

interface EmbedCodeProps {
  bookingKey: string;
  host: string;
  followDark: boolean;
  locale: string;
  onHostChange: (host: string) => void;
  onFollowDarkChange: (checked: boolean) => void;
}

/** The address of the site that serves the booking page, the dark-mode choice, and the code to paste. */
function EmbedCode({ bookingKey, host, followDark, locale, onHostChange, onFollowDarkChange }: EmbedCodeProps) {
  const t = useT();
  const hostOk = widgetOrigin(host) !== null;
  return (
    <div className="space-y-2">
      <Label htmlFor="ob-host">{t("onlinebooking.host.label")}</Label>
      <Input id="ob-host" name="host" type="url" translate="no" spellCheck={false} value={host} onChange={(e) => onHostChange(e.target.value)} className="font-mono" />
      <p className="text-sm text-muted-foreground">
        {withCode(t("onlinebooking.host.help"), { path: `/w/${bookingKey}` })}
      </p>
      {!hostOk && <FieldMessage>{t("onlinebooking.host.invalid")}</FieldMessage>}

      <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
        <div>
          <Label htmlFor="ob-follow-dark">{t("onlinebooking.followDark.label")}</Label>
          <p className="text-sm text-muted-foreground">{t("onlinebooking.followDark.help")}</p>
        </div>
        <Switch id="ob-follow-dark" checked={followDark} onCheckedChange={onFollowDarkChange} />
      </div>

      <CopyableCode
        id="ob-script"
        label={t("onlinebooking.script.label")}
        copyLabel={t("onlinebooking.script.copyAria")}
        rows={2}
        value={scriptSnippet(host, bookingKey, followDark, locale)}
        invalid={!hostOk}
      />
      <p className="text-sm text-muted-foreground">
        {withCode(t("onlinebooking.script.help"), { script: "script-src", frame: "frame-src" })}
      </p>

      <CopyableCode
        id="ob-snippet"
        label={t("onlinebooking.snippet.label")}
        copyLabel={t("onlinebooking.snippet.copyAria")}
        rows={3}
        value={embedSnippet(host, bookingKey, followDark, locale)}
        invalid={!hostOk}
      />
      <p className="text-sm text-muted-foreground">{withCode(t("onlinebooking.snippet.help"), { frame: "frame-src" })}</p>
      <p className="text-sm text-muted-foreground">{t("onlinebooking.snippet.origins")}</p>
    </div>
  );
}

/** Booking key and embed instructions; own form state is held by its parent. */
export function OnlineBookingEmbed({
  bookingKey,
  enabled,
  host,
  followDark,
  locale,
  onHostChange,
  onFollowDarkChange,
  onRotate,
}: {
  bookingKey: string | null;
  enabled: boolean;
  host: string;
  followDark: boolean;
  /** The language guests get the booking page in, as it is saved. */
  locale: string;
  onHostChange: (host: string) => void;
  onFollowDarkChange: (checked: boolean) => void;
  onRotate: () => void;
}) {
  const t = useT();
  const origin = widgetOrigin(host);
  // The page guests book on, whole: staff open it to see it and send it to guests, without building it from parts.
  const link = enabled && bookingKey && origin ? `${origin}/w/${bookingKey}` : null;
  return (
    <div id="settings-online-embed" className={cn("space-y-4 border-t pt-6", ANCHOR)}>
      <h3 className="font-display text-lg">{t("onlinebooking.embed.title")}</h3>
      {link && <BookingLink link={link} />}
      <BookingKey bookingKey={bookingKey} />

      <div>
        <Button type="button" variant="outline" onClick={() => onRotate()}>
          {t("onlinebooking.rotateKey")}
        </Button>
      </div>

      {enabled && bookingKey && (
        <EmbedCode
          bookingKey={bookingKey}
          host={host}
          followDark={followDark}
          locale={locale}
          onHostChange={onHostChange}
          onFollowDarkChange={onFollowDarkChange}
        />
      )}
    </div>
  );
}
