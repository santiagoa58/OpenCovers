import { useState } from "react";
import { PartySizeField } from "@/components/reservation/party-size-field";

/** The field with the state its caller would keep, so a tap changes what it shows. */
export function PartySizeHarness({ initial, onValue }: { initial: number; onValue: (value: number) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <PartySizeField
      label="Party size"
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue(next);
      }}
    />
  );
}
