import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MotionProvider } from "./motion-provider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

function Pair({ asChild = false }: { asChild?: boolean }) {
  return (
    <MotionProvider>
      <Tabs defaultValue="in">
        <TabsList aria-label="Account" asChild={asChild}>
          {asChild ? (
            <nav data-testid="own">
              <TabsTrigger value="in">In</TabsTrigger>
              <TabsTrigger value="up">Up</TabsTrigger>
            </nav>
          ) : (
            <>
              <TabsTrigger value="in">In</TabsTrigger>
              <TabsTrigger value="up">Up</TabsTrigger>
            </>
          )}
        </TabsList>
        <TabsContent value="in">First</TabsContent>
        <TabsContent value="up">Second</TabsContent>
      </Tabs>
    </MotionProvider>
  );
}

describe("Tabs", () => {
  it("switches on a click, focuses the tab and moves the pill with it", async () => {
    render(<Pair />);
    const up = screen.getByRole("tab", { name: "Up" });
    await userEvent.click(up);
    expect(up).toHaveAttribute("aria-selected", "true");
    expect(up).toHaveFocus();
    expect(up.querySelector('[data-slot="active-pill"]')).not.toBeNull();
    expect(screen.getByText("Second")).toBeVisible();
  });

  it("keeps the element a row brings with asChild, with the list's role and look", () => {
    render(<Pair asChild />);
    const own = screen.getByTestId("own");
    expect(own.tagName).toBe("NAV");
    expect(own).toHaveAttribute("role", "tablist");
    expect(own).toHaveAttribute("data-slot", "tabs-list");
    expect(own).not.toHaveAttribute("aschild");
  });
});
