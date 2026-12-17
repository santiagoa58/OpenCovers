import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Input } from "./input";

describe("Input", () => {
  it("keeps autofill out of a field unless it asks for it, and spelling help out of emails and addresses", () => {
    render(
      <>
        <Input aria-label="Plain" />
        <Input aria-label="Email" type="email" />
        <Input aria-label="Address" type="url" />
        <Input aria-label="Sign in" autoComplete="username" />
      </>,
    );
    expect(screen.getByLabelText("Plain")).toHaveAttribute("autocomplete", "off");
    expect(screen.getByLabelText("Plain")).not.toHaveAttribute("spellcheck");
    expect(screen.getByLabelText("Email")).toHaveAttribute("spellcheck", "false");
    expect(screen.getByLabelText("Address")).toHaveAttribute("spellcheck", "false");
    expect(screen.getByLabelText("Sign in")).toHaveAttribute("autocomplete", "username");
  });
});
