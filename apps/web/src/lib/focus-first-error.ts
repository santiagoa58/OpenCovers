/**
 * After a submit that found something wrong, the first field marked invalid takes the focus: the keyboard is where the
 * problem is, and a screen reader reads it. Waits a frame for the marks to be drawn.
 */
export function focusFirstError(form: HTMLElement | null): void {
  requestAnimationFrame(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
