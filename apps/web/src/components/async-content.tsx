import type { ReactNode } from "react";
import { cn } from "cn";
import { LoadError } from "@/components/load-error";
import { useArrival } from "@/components/ui/use-arrival";

interface AsyncContentProps {
  loading: boolean;
  error: unknown;
  retrying?: boolean;
  onRetry: () => void;
  what: string;
  empty: boolean;
  loadingContent: ReactNode;
  emptyContent: ReactNode;
  children: ReactNode;
  /** The layout of what is shown in the skeleton's place (its spacing), on the one box that holds it. */
  className?: string;
}

/**
 * A consistent read-only query boundary. Cached data remains visible during a
 * background refetch; an error screen appears only if there is no usable data.
 * What replaces the skeleton (the content, the empty state or the error) stands in one box where the skeleton
 * stood and fades in there (`useArrival`); `className` lays that box out, so the parts keep their spacing.
 */
export function AsyncContent({
  loading,
  error,
  retrying,
  onRetry,
  what,
  empty,
  loadingContent,
  emptyContent,
  children,
  className,
}: AsyncContentProps) {
  const arrival = useArrival(loading);
  if (loading) return <>{loadingContent}</>;
  return (
    <div data-slot="async-content" className={cn(arrival, className)}>
      {shown({ error, empty, what, retrying, onRetry, emptyContent, children })}
    </div>
  );
}

function shown({ error, empty, what, retrying, onRetry, emptyContent, children }: Omit<AsyncContentProps, "loading" | "loadingContent" | "className">) {
  if (error) return <LoadError what={what} error={error} retrying={retrying} onRetry={onRetry} />;
  return empty ? emptyContent : children;
}
