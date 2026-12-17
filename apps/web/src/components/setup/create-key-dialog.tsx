import { errorMessage } from "@/lib/error-message";
import { useT } from "@/i18n";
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
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { FieldMessage } from "@/components/form-parts";

interface KeyFormValues {
  principal: string;
  role: "read" | "write";
}

export function CreateKeyDialog({
  venueId,
  open,
  onOpenChange,
}: {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [generated, setGenerated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<KeyFormValues>({ defaultValues: { principal: "", role: "write" } });

  useEffect(() => {
    if (open) {
      reset({ principal: "", role: "write" });
      setGenerated(null);
      setCopied(false);
    }
  }, [open, reset]);

  async function onSubmit(values: KeyFormValues) {
    const key = `oc_${crypto.randomUUID().replace(/-/g, "")}`;
    try {
      await api.createVenueKey(venueId, {
        key,
        principal: values.principal,
        role: values.role,
      });
      await queryClient.invalidateQueries({ queryKey: ["keys", venueId] });
      setGenerated(key);
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to the button, until the next try.
      setError("root", { message: errorMessage(err, t("setup.keys.createFailed")) }); // i18n-ok
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(generated as string);
    setCopied(true);
    toast.success(t("setup.keys.copied"));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("setup.keys.dialogTitle")}</DialogTitle>
          <DialogDescription>{t("setup.keys.dialogDescription")}</DialogDescription>
        </DialogHeader>

        {generated ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("setup.keys.copyNow")}
            </p>
            <div className="flex items-start gap-2">
              <code className="flex-1 break-all rounded-md bg-muted px-3 py-2 text-sm">
                {generated}
              </code>
              <Button variant="outline" size="icon" aria-label={t("setup.keys.copyLabel")} onClick={copy}>
                {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
              </Button>
            </div>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>{t("common.done")}</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="key-principal">{t("setup.keys.principal")}</Label>
              <Input
                id="key-principal"
                spellCheck={false}
                placeholder={t("setup.keys.principalPlaceholder")}
                {...register("principal", { required: t("setup.keys.principalRequired") })}
              />
              {errors.principal && (
                <FieldMessage>{errors.principal.message}</FieldMessage>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="key-role">{t("setup.keys.role")}</Label>
              <NativeSelect id="key-role" {...register("role")}>
                <option value="read">{t("setup.keys.roleRead")}</option>
                <option value="write">{t("setup.keys.roleWrite")}</option>
              </NativeSelect>
              <p className="text-sm text-muted-foreground">
                {t("setup.keys.roleHelp")}
              </p>
            </div>

            {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" pending={isSubmitting} pendingLabel={t("setup.keys.creating")}>
                {t("setup.keys.create")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
