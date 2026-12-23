import {
  type CellValue,
  type Change,
  type Column,
  type Find,
  readText,
} from "../model";

/**
 * Reads text into cells: what is pasted, and files that are imported. Options that are
 * not there yet are collected in `changes`, which go first when it is saved.
 */
export function createReader(columns: Column[], find: Find) {
  const known = new Map(columns.map((c) => [c.id, c]));
  const changes: Change[] = [];
  return {
    changes,
    /** Undefined when the column cannot take it. */
    read(id: string, text: string): CellValue | undefined {
      const column = known.get(id);
      const read = column && readText(column, text, find);
      if (!column || !read) return undefined;
      for (const option of read.options ?? [])
        changes.push({ do: "option.add", column: id, option });
      // The next cell with the same word finds the option that is being made.
      if (read.options?.length)
        known.set(id, {
          ...column,
          options: [...(column.options ?? []), ...read.options],
        });
      return read.value;
    },
  };
}
