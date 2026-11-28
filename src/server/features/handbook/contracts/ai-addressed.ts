/** AI-addressed text found on a page (SUPP-19). Split from collectors.ts (max-lines). */
export type AiAddressedText = {
  location: "text" | "comment" | "attribute" | "meta" | "jsonld";
  /** Comment / attribute / meta / JSON-LD, or an element hidden by attribute or inline style. */
  hidden: boolean;
  pattern: "A" | "B";
  text: string;
};
