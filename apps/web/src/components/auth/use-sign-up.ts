import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/error-message";
import { isServerUnreachable } from "@/lib/server-status";
import { useT } from "@/i18n";

export interface SignUpValues {
  name: string;
  email: string;
  password: string;
}

/** Creates the account. A failure is kept as text to show; success calls `onSuccess`. */
export function useSignUp(invitationToken: string | undefined, onSuccess: (() => void) | undefined) {
  const t = useT();
  const [serverError, setServerError] = useState<string | null>(null);

  async function signUp(values: SignUpValues) {
    setServerError(null);
    let error: Awaited<ReturnType<typeof authClient.signUp.email>>["error"];
    try {
      ({ error } = await authClient.signUp.email({
        ...values,
        ...(invitationToken
          ? { fetchOptions: { headers: { "X-Invitation-Token": invitationToken } } }
          : {}),
      }));
    } catch (err) {
      // The client throws when no answer comes back at all.
      const message = isServerUnreachable(err) ? t("errors.serverUnreachable") : t("auth.signUp.failed");
      setServerError(message);
      return;
    }
    if (error) {
      setServerError(authErrorMessage(error, t("auth.signUp.failed")));
      return;
    }
    onSuccess?.();
  }

  return { serverError, signUp };
}
