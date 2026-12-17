import { type FormEvent, useId, useState } from "react";
import { FieldMessage, FormSection } from "@/components/form-parts";
import { tableIdFrom } from "@/components/setup/table-form-dialog";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import type { Table } from "@/lib/api";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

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
  const taken = (name: string) => others.some((other) => same(other.name, name));
  const [name, setName] = useState(() => {
    if (table) return table.name;
    let number = 1;
    while (taken(t("layouts.extra.defaultName", { number }))) number += 1;
    return t("layouts.extra.defaultName", { number });
  });
  const [seats, setSeats] = useState(String(table?.seats ?? 4));
  const [zone, setZone] = useState(table?.zone ?? "");
  const [shape, setShape] = useState(table?.shape ?? "square");
  const [tried, setTried] = useState(false);
  const zones = [...new Set(others.map((other) => other.zone).filter(Boolean))];
  const nameProblem = !name.trim() ? t("setup.form.nameRequired") : taken(name) ? t("layouts.extra.nameTaken") : null;
  const count = Number(seats);
  const seatsProblem = Number.isInteger(count) && count >= 1 ? null : t("setup.table.seatsMin");

  function submit(event: FormEvent) {
    event.preventDefault();
    // The dialog is inside the editor's own, whose form must not be sent with it.
    event.stopPropagation();
    setTried(true);
    if (nameProblem || seatsProblem) return;
    onSave({
      ...(table ?? { id: tableIdFrom(name, others.map((other) => other.id)), posX: 0, posY: 0, rotation: 0 }),
      name: name.trim(),
      seats: count,
      zone: zone.trim(),
      shape,
    });
  }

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
        <form noValidate onSubmit={submit} className="space-y-4">
          {!table && spare.length > 0 && <h3 className="text-sm font-semibold">{t("layouts.extra.new")}</h3>}
          <div className="space-y-2">
            <Label htmlFor={`${id}-name`}>{t("layouts.extra.name")}</Label>
            <Input id={`${id}-name`} value={name} aria-invalid={(tried && nameProblem !== null) || undefined} onChange={(event) => setName(event.target.value)} />
            {tried && nameProblem && <FieldMessage>{nameProblem}</FieldMessage>}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor={`${id}-seats`}>{t("layouts.extra.seats")}</Label>
              <Input id={`${id}-seats`} type="number" inputMode="numeric" min={1} value={seats} aria-invalid={(tried && seatsProblem !== null) || undefined} onChange={(event) => setSeats(event.target.value)} />
              {tried && seatsProblem && <FieldMessage>{seatsProblem}</FieldMessage>}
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
          <div className="space-y-2">
            <Label htmlFor={`${id}-zone`}>{t("layouts.extra.zone")}</Label>
            <Input id={`${id}-zone`} list={`${id}-zones`} value={zone} onChange={(event) => setZone(event.target.value)} />
            <datalist id={`${id}-zones`}>
              {zones.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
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
