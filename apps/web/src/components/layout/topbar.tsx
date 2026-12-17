import { BrandMark } from "@/components/brand/brand-mark";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { signOut } from "@/lib/forget";
import { useVenues } from "@/hooks/use-venues";
import { useT } from "@/i18n";
import { personInitials } from "@/lib/format";
import { AssistantToggle } from "@/components/assistant/assistant-toggle";
import { useUiStore } from "@/stores/ui-store";
import { LanguageSelect } from "./language-select";
import { ThemeToggle } from "./theme-toggle";

export function Topbar({ name, email }: { name?: string; email?: string }) {
  const t = useT();
  const { data } = useVenues();
  const venueId = useUiStore((s) => s.venueId);
  const setVenue = useUiStore((s) => s.setVenue);
  const venues = data?.venues ?? [];
  const initials = personInitials(name, email);

  return (
    <header className="print:hidden sticky top-0 z-10 border-b bg-background/95 backdrop-blur max-[18rem]:static">
      {/* The venue name is never cut: with larger text the mark steps aside first, then the name takes its own line. */}
      <div className="flex min-h-16 items-center justify-between gap-x-3 gap-y-2 px-4 max-[18rem]:flex-wrap max-[18rem]:py-2 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2 max-[18rem]:order-last max-[18rem]:basis-full">
          <BrandMark className="size-8 shrink-0 text-brand max-xs:hidden lg:hidden" />
          {venues.length > 0 && (
            <Select value={venueId ?? ""} onValueChange={setVenue}>
              <SelectTrigger className="w-full max-w-[13.75rem] min-w-0 max-[18rem]:max-w-none sm:w-[13.75rem]" aria-label={t("layout.topbar.venue")}>
                <SelectValue placeholder={t("layout.topbar.venue")} />
              </SelectTrigger>
              <SelectContent>
                {venues.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex items-center gap-1 max-[18rem]:ml-auto sm:gap-3">
          <AssistantToggle />
          {/* On a phone these two live in the More sheet, so the venue name keeps its room. */}
          <div className="contents max-sm:hidden">
            <LanguageSelect />
            <ThemeToggle />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="rounded-full" aria-label={t("layout.topbar.account", { initials })}>
                {initials}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void signOut()}>
                {t("layout.topbar.signOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
