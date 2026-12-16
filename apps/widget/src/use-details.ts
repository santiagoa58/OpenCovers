import { useRef, useState } from "react";
import type { DetailErrors } from "./validate";

export type FormErrors = DetailErrors & { time?: "validate.time" };

/** What the guest types on the last step, and the errors of both forms. Kept above the steps so Back loses nothing. */
export function useDetails() {
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [note, setNote] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const contactRef = useRef<HTMLInputElement>(null);
  return { name, setName, contact, setContact, note, setNote, honeypot, setHoneypot, errors, setErrors, nameRef, contactRef };
}

export type Details = ReturnType<typeof useDetails>;
