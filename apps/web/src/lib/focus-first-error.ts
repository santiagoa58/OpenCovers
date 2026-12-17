/**
 * After a submit that found something wrong, the keyboard goes where the problem is, and a screen reader reads it: the
 * first field marked invalid takes the focus, or, when no field is marked, the first message under a field. Waits a
 * frame for the marks to be drawn.
 */
export function focusFirstError(form: HTMLElement | null): void {
  requestAnimationFrame(() => {
    const field = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (field) return field.focus();
    const message = form?.querySelector<HTMLElement>('[data-slot="field-message"]');
    if (!message) return;
    message.tabIndex = -1;
    message.focus();
  });
}
