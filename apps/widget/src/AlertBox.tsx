/** Where the last failure is told. The live region is always there, so a message that appears is announced. */
export function AlertBox({ text }: { text: string | null }) {
  return (
    <div role="alert" className={text ? "rounded-oc border border-danger p-3 text-danger" : undefined}>
      {text}
    </div>
  );
}
