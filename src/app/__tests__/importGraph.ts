import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SRC_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const importFromPattern =
  /^\s*import\s+(?!type\b)[\s\S]*?\s+from\s+["']([^"']+)["'];?/gm;
const exportFromPattern =
  /^\s*export\s+(?!type\b)[\s\S]*?\s+from\s+["']([^"']+)["'];?/gm;
const sideEffectImportPattern = /^\s*import\s+["']([^"']+)["'];?/gm;

function resolveLocalModule(fromFile: string, specifier: string) {
  if (specifier.startsWith("@/")) {
    return resolveModulePath(path.join(SRC_ROOT, specifier.slice(2)));
  }
  if (specifier.startsWith(".")) {
    return resolveModulePath(path.resolve(path.dirname(fromFile), specifier));
  }
  return null;
}

function resolveModulePath(basePath: string) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.tsx"),
  ];
  return (
    candidates.find(
      (candidate) =>
        (candidate.endsWith(".ts") || candidate.endsWith(".tsx")) &&
        existsSync(candidate),
    ) ?? null
  );
}

function localValueSpecifiers(source: string) {
  const specifiers = new Set<string>();
  for (const pattern of [
    importFromPattern,
    exportFromPattern,
    sideEffectImportPattern,
  ]) {
    pattern.lastIndex = 0;
    let match = pattern.exec(source);
    while (match != null) {
      specifiers.add(match[1]);
      match = pattern.exec(source);
    }
  }
  return specifiers;
}

/** Every file of ours that comes along when this one is loaded. Not what is only loaded
    later, with `import()`. */
export function collectStaticValueImportGraph(entry: string) {
  const visited = new Set<string>();
  const pending = [entry];

  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || visited.has(current)) {
      continue;
    }
    visited.add(current);

    const source = readFileSync(current, "utf8");
    for (const specifier of localValueSpecifiers(source)) {
      const resolved = resolveLocalModule(current, specifier);
      if (resolved && !visited.has(resolved)) {
        pending.push(resolved);
      }
    }
  }

  return visited;
}
