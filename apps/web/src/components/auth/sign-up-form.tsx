import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { FieldMessage } from "@/components/form-parts";
import { useSignUp, type SignUpValues } from "./use-sign-up";

/** A label, the input passed in, and the message under it when the value is refused. */
function SignUpField({ id, label, message, children }: { id: string; label: string; message?: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {message && <FieldMessage>{message}</FieldMessage>}
    </div>
  );
}

export function SignUpForm({
  invitationToken,
  onSuccess,
}: {
  invitationToken?: string;
  onSuccess?: () => void;
}) {
  const t = useT();
  const { serverError, signUp } = useSignUp(invitationToken, onSuccess);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignUpValues>();

  return (
    <form onSubmit={handleSubmit(signUp)} className="space-y-4 pt-4">
      <SignUpField id="signup-name" label={t("auth.field.name")} message={errors.name?.message}>
        <Input
          id="signup-name"
          autoComplete="name"
          placeholder={t("auth.signUp.namePlaceholder")}
          {...register("name", { required: t("auth.error.nameRequired") })}
        />
      </SignUpField>

      <SignUpField id="signup-email" label={t("auth.field.email")} message={errors.email?.message}>
        <Input
          id="signup-email"
          type="email"
          autoComplete="email"
          placeholder={t("common.emailPlaceholder")}
          {...register("email", { required: t("auth.error.emailRequired") })}
        />
      </SignUpField>

      <SignUpField id="signup-password" label={t("auth.field.password")} message={errors.password?.message}>
        <Input
          id="signup-password"
          type="password"
          autoComplete="new-password"
          placeholder={t("auth.signUp.passwordPlaceholder")}
          {...register("password", {
            required: t("auth.error.passwordRequired"),
            minLength: {
              value: 8,
              message: t("auth.error.passwordMin"),
            },
          })}
        />
      </SignUpField>

      {serverError && <InlineAlert>{serverError}</InlineAlert>}

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? t("auth.signUp.submitting") : t("auth.signUp.submit")}
      </Button>
    </form>
  );
}
