import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AsyncContent } from "./async-content";

function Shown({ loading, empty = false }: { loading: boolean; empty?: boolean }) {
  return (
    <AsyncContent
      loading={loading}
      error={null}
      onRetry={() => {}}
      what="the list"
      empty={empty}
      loadingContent={<p>Waiting</p>}
      emptyContent={<p>Nothing yet</p>}
      className="space-y-5"
    >
      <p>First</p>
      <p>Second</p>
    </AsyncContent>
  );
}

describe("AsyncContent", () => {
  it("puts what replaces the skeleton in one box with the spacing it is given, fading in", () => {
    const { rerender } = render(<Shown loading />);
    expect(screen.getByText("Waiting")).toBeInTheDocument();
    rerender(<Shown loading={false} />);
    const box = screen.getByText("First").parentElement;
    expect(box).toBe(screen.getByText("Second").parentElement);
    expect(box).toHaveClass("space-y-5", "animate-fade");
  });

  it("does not fade in what was there at once, and fades in an empty state that follows a wait", () => {
    const { unmount } = render(<Shown loading={false} />);
    expect(screen.getByText("First").parentElement).not.toHaveClass("animate-fade");
    unmount();
    const { rerender } = render(<Shown loading empty />);
    rerender(<Shown loading={false} empty />);
    expect(screen.getByText("Nothing yet").parentElement).toHaveClass("animate-fade");
  });
});
