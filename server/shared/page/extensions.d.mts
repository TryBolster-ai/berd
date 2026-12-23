import type { Extensions } from "@tiptap/core";

export declare const PAGE_FORMAT: number;
export declare const BLOCKS: string[];
export declare const TINTS: string[];
export declare const MARKDOWN_ATTRS: Record<string, string[]>;
export declare const MARKDOWN_MARKS: string[];
export declare const newBlockId: () => string;
export declare const pageExtensions: (options?: {
  ids?: Record<string, unknown>;
}) => Extensions;
