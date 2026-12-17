import { useNavigation } from "@/components/layout/navigation";

/** Says whether a navigation context is there. */
export function Probe() {
  return <p>{useNavigation() === null ? "none" : "some"}</p>;
}
