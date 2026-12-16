import type { UseFormReturn } from "react-hook-form";
import { FieldMessage } from "@/components/form-parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import type { Table } from "@/lib/api";
import { tableIdFrom } from "./table-id";
import type { TableFormValues } from "./use-table-form";

interface FieldsProps {
  form: UseFormReturn<TableFormValues>;
  editing: boolean;
}

export function TableNameField({ form, editing, existing }: FieldsProps & { existing: Table[] }) {
  const t = useT();
  const { register, setValue, formState: { errors, dirtyFields } } = form;
  const sameName = (name: string) => existing.some((table) => table.layoutOnly && table.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  return (
    <div className="space-y-2">
      <Label htmlFor="table-name">{t("setup.form.name")}</Label>
      <Input
        id="table-name"
        placeholder={t("setup.table.namePlaceholder")}
        {...register("name", {
          required: t("setup.form.nameRequired"),
          // An extra table of a floor layout is not in this list, so staff could not tell the two apart later.
          validate: (name) => !sameName(name) || t("layouts.extra.nameTaken"),
          // The id follows the name until a person writes their own.
          onChange: (event) => {
            if (!editing && !dirtyFields.id) setValue("id", tableIdFrom(event.target.value, existing.map((table) => table.id)));
          },
        })}
      />
      {errors.name && <FieldMessage>{errors.name.message}</FieldMessage>}
    </div>
  );
}

export function TableSeatsAndShape({ form }: Pick<FieldsProps, "form">) {
  const t = useT();
  const { register, formState: { errors } } = form;
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="space-y-2">
        <Label htmlFor="table-seats">{t("setup.table.seats")}</Label>
        <Input
          id="table-seats"
          type="number"
          min={1}
          {...register("seats", {
            required: t("setup.table.seatsRequired"),
            valueAsNumber: true,
            min: { value: 1, message: t("setup.table.seatsMin") },
          })}
        />
        {errors.seats && <FieldMessage>{errors.seats.message}</FieldMessage>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="table-shape">{t("setup.table.shape")}</Label>
        <NativeSelect id="table-shape" {...register("shape")}>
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

export function TableIdField({ form, editing }: FieldsProps) {
  const t = useT();
  const { register, formState: { errors } } = form;
  return (
    <div className="space-y-2">
      <Label htmlFor="table-id">{t("setup.table.id")}</Label>
      <Input
        id="table-id"
        placeholder="t1" // i18n-ok
        disabled={editing}
        aria-describedby="table-id-help"
        className="font-mono"
        {...register("id", { required: t("setup.table.idRequired") })}
      />
      <p id="table-id-help" className="text-sm text-muted-foreground">
        {editing ? t("setup.table.idFixed") : t("setup.table.idHelp")}
      </p>
      {errors.id && <FieldMessage>{errors.id.message}</FieldMessage>}
    </div>
  );
}
