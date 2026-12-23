import type { Brought } from "../drive/dropped";
import { type Plan, planImport } from "./plan";
import { readZip, type ZipEntry } from "./zip";

/** Files as they come from a zip, or from a folder on this computer. Notion puts zips
    in its zip when there is much, and those belong together. */
async function open(zip: Blob): Promise<ZipEntry[]> {
  const found = await readZip(zip);
  if (!found.length || !found.every((e) => /\.zip$/i.test(e.path)))
    return found;
  const parts: ZipEntry[] = [];
  for (const part of found) parts.push(...(await readZip(await part.read())));
  return parts;
}

export async function readExport(brought: Brought[]): Promise<Plan> {
  const all: ZipEntry[] = [];
  for (const { path, file } of brought) {
    if (!file) continue;
    if (path.length === 0 && /\.zip$/i.test(file.name))
      all.push(...(await open(file)));
    else
      all.push({
        path: [...path, file.name].join("/"),
        size: file.size,
        read: async () => file,
      });
  }
  return planImport(all);
}

export const nameOfExport = (brought: Brought[], plan: Plan) => {
  if (plan.from === "notion") return "Notion";
  const [{ path, file }] = brought;
  return path[0] ?? file?.name.replace(/\.\w+$/, "") ?? "Import";
};
