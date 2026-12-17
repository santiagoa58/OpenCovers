import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useT, type Translate } from "@/i18n";
import { api } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";
import {
  missingForPublishing,
  parseForm,
  toForm,
  type FormErrors,
  type PublicProfile,
  type PublicProfileForm,
} from "@/lib/public-profile";
import { toast } from "@/lib/toast";

/** What the venue still lacks before its profile can be published, in words. */
function missingItems(form: PublicProfileForm, t: Translate): string[] {
  const items = [...missingForPublishing(form)];
  const latLon = (form.latitude.trim() === "") !== (form.longitude.trim() === "");
  if (latLon) items.push(t("publicprofile.missing.latLon"));
  if (items.length === 0) items.push(t("publicprofile.missing.venueName"));
  return items;
}

function useSaveProfile(venueId: string, form: PublicProfileForm, setIncomplete: (items: string[] | null) => void) {
  const t = useT();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: Partial<PublicProfile>) => api.setPublicProfile(venueId, update),
    onSuccess: (profile) => {
      queryClient.setQueryData(["public-profile", venueId], profile);
      setIncomplete(null);
      toast.success(t("publicprofile.saved"));
    },
    onError: (err) => {
      if (isApiError(err, "public_profile_incomplete")) {
        setIncomplete(missingItems(form, t));
        return;
      }
      toast.error(
        isApiError(err, "forbidden")
          ? t("publicprofile.forbidden")
          : errorMessage(err, t("publicprofile.saveFailed")),
      );
    },
  });
}

/** What is typed in the public profile card, the checks on it, what the server found missing, and the save. */
export function usePublicProfileForm(venueId: string, data: PublicProfile) {
  const t = useT();
  const [form, setForm] = useState<PublicProfileForm>(() => toForm(data));
  const [errors, setErrors] = useState<FormErrors>({});
  const [incomplete, setIncomplete] = useState<string[] | null>(null);

  useEffect(() => {
    setForm(toForm(data));
    setErrors({});
    setIncomplete(null);
  }, [data]);

  const save = useSaveProfile(venueId, form, setIncomplete);

  function submit() {
    const result = parseForm(form, data);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setIncomplete(null);
    if (Object.keys(result.update).length === 0) {
      toast.info(t("publicprofile.nothingToSave"));
      return;
    }
    save.mutate(result.update);
  }

  return { form, setForm, errors, incomplete, saving: save.isPending, submit };
}
