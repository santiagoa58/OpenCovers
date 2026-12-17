import { currentLocale } from "@/i18n";

/** "Ana, Luis and Marta", in the language on screen. */
export const listText = (names: string[]) => new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(names);
