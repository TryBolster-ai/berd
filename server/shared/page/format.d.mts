import type { JSONContent } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";

export declare const pageSchema: Schema;
export declare const emptyPage: () => JSONContent;
export declare const isEmptyPage: (page: JSONContent) => boolean;
export declare const readPage: (json: unknown) => JSONContent;
export declare const markdownToPage: (text: string) => JSONContent;
export declare const pageToMarkdown: (json: JSONContent) => string;
export declare const pageToText: (json: JSONContent) => string;
export declare const settle: (
  json: JSONContent,
  accept?: boolean,
) => JSONContent;
