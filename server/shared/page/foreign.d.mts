export function outsideCode(
  markdown: string,
  change: (text: string) => string,
): string;
export function tidyLists(markdown: string): string;
export function readHtmlBlocks(markdown: string): string;
