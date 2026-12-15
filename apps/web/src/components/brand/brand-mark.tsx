import { cn } from "cn";

// The path data of docs/brand/svg/mark.svg, written by `node docs/brand/build.mjs`. A test keeps the two equal.
const SEATED =
  "M114.01 45.21A56 56 0 0 1 114.01 74.79A7 7 0 0 1 100.51 71.09A42 42 0 0 0 100.51 48.91A7 7 0 0 1 114.01 45.21Z" +
  "M99.82 99.38A56 56 0 0 1 74.2 114.17A7 7 0 0 1 70.65 100.63A42 42 0 0 0 89.86 89.53A7 7 0 0 1 99.82 99.38Z" +
  "M45.8 114.17A56 56 0 0 1 20.18 99.38A7 7 0 0 1 30.14 89.53A42 42 0 0 0 49.35 100.63A7 7 0 0 1 45.8 114.17Z" +
  "M5.99 74.79A56 56 0 0 1 5.99 45.21A7 7 0 0 1 19.49 48.91A42 42 0 0 0 19.49 71.09A7 7 0 0 1 5.99 74.79Z" +
  "M20.18 20.62A56 56 0 0 1 45.8 5.83A7 7 0 0 1 49.35 19.37A42 42 0 0 0 30.14 30.47A7 7 0 0 1 20.18 20.62Z";
const OPEN_SEAT =
  "M74.2 5.83A56 56 0 0 1 99.82 20.62A7 7 0 0 1 89.86 30.47A42 42 0 0 0 70.65 19.37A7 7 0 0 1 74.2 5.83Z";

/**
 * The OpenCovers mark: a round table seen from above with six chairs, one of them open. The table and the seated
 * chairs take their color from `currentColor`; the open seat takes the brand amber (`--brand-seat`).
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden="true"
      className={cn("size-6 shrink-0", className)}
      fill="currentColor"
    >
      <circle cx="60" cy="60" r="28" />
      <path d={SEATED} />
      <path className="fill-brand-seat" d={OPEN_SEAT} />
    </svg>
  );
}

/**
 * Mark plus the League Spartan wordmark, in the proportions of the horizontal logo (docs/brand): the "O" is as tall
 * as the table and level with it, and the space between the chairs and the wordmark is the table's radius.
 */
export function BrandLogo({
  className,
  showWordmark = true,
  wordmarkClassName,
}: {
  className?: string;
  showWordmark?: boolean;
  /** For a place that can run out of room for the name, such as a narrow drawer at a large text size. */
  wordmarkClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-brand", className)}>
      <BrandMark className="size-8" />
      {showWordmark && (
        <span className={cn("translate-y-[0.09em] font-display text-[1.375rem] leading-none text-foreground", wordmarkClassName)}>
          {"OpenCovers"}
        </span>
      )}
    </span>
  );
}
