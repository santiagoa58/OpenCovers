import { CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { jsonLdUrl } from "@/lib/public-profile";
import { toast } from "@/lib/toast";

/** The address search engines read the profile from, with a button to copy it, and what the page leaves out. */
export function PublicProfileUrl({ venueId }: { venueId: string }) {
  const t = useT();
  const url = jsonLdUrl(window.location.origin, venueId);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("publicprofile.url.copied"));
    } catch {
      toast.error(t("publicprofile.url.copyFailed"));
    }
  }

  return (
    <div className="space-y-3 border-t pt-6">
      <h3 className="font-display text-lg">{t("publicprofile.preview.title")}</h3>
      <div className="space-y-2">
        <Label htmlFor="pp-url">{t("publicprofile.url.label")}</Label>
        <div className="flex gap-2">
          <Input id="pp-url" readOnly translate="no" value={url} className="font-mono" />
          <Button type="button" variant="outline" size="icon" aria-label={t("publicprofile.url.copyAria")} onClick={() => void copy()}>
            <CopyIcon className="size-4" />
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">{t("publicprofile.url.help")}</p>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{t("publicprofile.note.name")}</li>
        <li>{t("publicprofile.note.hours")}</li>
      </ul>
    </div>
  );
}
