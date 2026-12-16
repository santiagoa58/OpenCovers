import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { PlugZapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n";
import { errorMessage } from "@/lib/error-message";

function Waiting() {
  return (
    <div className="space-y-3 p-4" aria-busy="true">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}

function StatusFailed({ status }: { status: UseQueryResult<{ enabled: boolean }> }) {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <p role="alert" className="text-sm text-muted-foreground">
        {errorMessage(status.error, t("assistant.statusFailed"))}
      </p>
      <Button variant="outline" size="sm" disabled={status.isRefetching} onClick={() => void status.refetch()}>
        {t("common.tryAgain")}
      </Button>
    </div>
  );
}

function NotSetUp() {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
      <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <PlugZapIcon className="size-6" />
      </span>
      <p className="font-medium">{t("assistant.notSetUp.title")}</p>
      <p className="max-w-xs text-sm text-muted-foreground">{t("assistant.notSetUp.description")}</p>
    </div>
  );
}

/** The conversation when the server has the assistant turned on, and what to do about it when it has not. */
export function AssistantBody({ status, children }: { status: UseQueryResult<{ enabled: boolean }>; children: ReactNode }) {
  if (status.isPending) return <Waiting />;
  if (status.isError) return <StatusFailed status={status} />;
  if (!status.data.enabled) return <NotSetUp />;
  return <>{children}</>;
}
