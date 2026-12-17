import { render, screen } from "@testing-library/react";
import { MotionConfigContext } from "motion/react";
import { use } from "react";
import { describe, expect, it } from "vitest";
import { MotionProvider } from "./motion-provider";

function Config() {
  const config = use(MotionConfigContext);
  return <output>{config.reducedMotion}</output>;
}

describe("MotionProvider", () => {
  it("follows the person's wish for less motion", () => {
    render(
      <MotionProvider>
        <Config />
      </MotionProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("user");
  });
});
