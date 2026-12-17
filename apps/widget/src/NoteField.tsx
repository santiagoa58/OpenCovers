import type { Translate } from "./messages";
import { Field } from "./ui";
import { inputClass } from "./ui-classes";

/** The optional note to the venue. */
export function NoteField(props: { t: Translate; id: string; value: string; onChange(value: string): void }) {
  const { t, id, value, onChange } = props;
  return (
    <Field id={id} label={t("field.note")} hint={t("field.noteHint")}>
      <textarea
        id={id}
        rows={3}
        maxLength={500}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-hint`}
        className={inputClass}
      />
    </Field>
  );
}
