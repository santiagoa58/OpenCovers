import { useId } from "react";
import { FieldMessage, FormSection } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import type { Table } from "@/lib/api";
import { useExtraTableForm, type ExtraTableForm } from "./use-extra-table-form";

/** The seats, the shape and the area of the table. */
function SeatsAndShape({ id, form }: { id: string; form: ExtraTableForm }) {
  const t = useT();
  const { seats, setSeats, shape, setShape, tried, seatsProblem } = form;
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="space-y-2">
        <Label htmlFor={`${id}-seats`}>{t("layouts.extra.seats")}</Label>
        <Input id={`${id}-seats`} name="seats" type="number" inputMode="numeric" min={1} value={seats} aria-invalid={(tried && seatsProblem !== null) || undefined} aria-describedby={tried && seatsProblem ? `${id}-seats-error` : undefined} onChange={(event) => setSeats(event.target.value)} />
        {tried && seatsProblem && <FieldMessage id={`${id}-seats-error`}>{seatsProblem}</FieldMessage>}
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-shape`}>{t("layouts.extra.shape")}</Label>
        <NativeSelect id={`${id}-shape`} value={shape} onChange={(event) => setShape(event.target.value)}>
          <option value="round">{t("setup.table.shape.round")}</option>
          <option value="oval">{t("setup.table.shape.oval")}</option>
          <option value="square">{t("setup.table.shape.square")}</option>
          <option value="rectangle">{t("setup.table.shape.rectangle")}</option>
          <option value="long">{t("setup.table.shape.long")}</option>
        </NativeSelect>
      </div>
    </div>
  );
}

/** The fields of the table: its name, its seats and shape, and the area it is in. */
function ExtraTableFields({ id, form, others }: { id: string; form: ExtraTableForm; others: Table[] }) {
  const t = useT();
  const { name, setName, zone, setZone, tried, nameProblem } = form;
  const zones = [...new Set(others.map((other) => other.zone).filter(Boolean))];
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${id}-name`}>{t("layouts.extra.name")}</Label>
        <Input id={`${id}-name`} name="name" value={name} aria-invalid={(tried && nameProblem !== null) || undefined} aria-describedby={tried && nameProblem ? `${id}-name-error` : undefined} onChange={(event) => setName(event.target.value)} />
        {tried && nameProblem && <FieldMessage id={`${id}-name-error`}>{nameProblem}</FieldMessage>}
      </div>
      <SeatsAndShape id={id} form={form} />
      <div className="space-y-2">
        <Label htmlFor={`${id}-zone`}>{t("layouts.extra.zone")}</Label>
        <Input id={`${id}-zone`} name="zone" list={`${id}-zones`} value={zone} onChange={(event) => setZone(event.target.value)} />
        <datalist id={`${id}-zones`}>
          {zones.map((zoneName) => (
            <option key={zoneName} value={zoneName} />
          ))}
        </datalist>
      </div>
    </>
  );
}

/** A table that is only in the room with a layout: one the restaurant already has, a new one, or `table` to change. */
export function ExtraTableDialog({
  table,
  spare,
  others,
  sharedWith = [],
  onSave,
  onClose,
}: {
  table?: Table;
  /** Extra tables that this layout does not use yet. */
  spare: Table[];
  /** Every other table there is, so that no two have the same name. */
  others: Table[];
  /** The names of other layouts that use this table. */
  sharedWith?: string[];
  onSave: (table: Table) => void;
  onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const form = useExtraTableForm(table, others, onSave);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{table ? t("layouts.extra.editTitle", { name: table.name }) : t("layouts.extra.addTitle")}</DialogTitle>
          <DialogDescription>
            {sharedWith.length > 0 ? t("layouts.extra.shared", { layouts: sharedWith.join(", ") }) : t("layouts.extra.description")}
          </DialogDescription>
        </DialogHeader>
        {!table && spare.length > 0 && (
          <FormSection title={t("layouts.extra.existing")}>
            <div className="space-y-2">
              {spare.map((other) => (
                <ChoiceButton key={other.id} title={other.name} hint={[t("common.seats", { count: other.seats }), other.zone].filter(Boolean).join(" · ")} onClick={() => onSave(other)} />
              ))}
            </div>
          </FormSection>
        )}
        <form noValidate onSubmit={form.submit} className="space-y-4">
          {!table && spare.length > 0 && <h3 className="text-sm font-semibold">{t("layouts.extra.new")}</h3>}
          <ExtraTableFields id={id} form={form} others={others} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit">{table ? t("layouts.extra.save") : t("layouts.extra.add")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
