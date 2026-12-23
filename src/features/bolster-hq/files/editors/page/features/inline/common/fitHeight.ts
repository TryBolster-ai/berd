/** Makes a field as high as what is in it. Safari before 26 does not know the style
    `field-sizing`, and neither does the desktop app on an older Mac. */
export function fitHeight(field: HTMLTextAreaElement | null) {
  if (!field || globalThis.CSS?.supports?.("field-sizing", "content")) return;
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
}
