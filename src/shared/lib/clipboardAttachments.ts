export function getImageFilesFromClipboardItems(
  items: DataTransferItemList,
): File[] {
  return Array.from(items)
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));
}

export function getFilesFromClipboardData(
  clipboardData: Pick<DataTransfer, "items" | "files"> | null | undefined,
): File[] {
  if (!clipboardData) return [];
  const fromItems = Array.from(clipboardData.items ?? [])
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));
  if (fromItems.length > 0) return fromItems;
  return Array.from(clipboardData.files ?? []);
}
