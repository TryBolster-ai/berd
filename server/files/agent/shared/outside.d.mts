import type { JSONContent } from "@tiptap/core";

export declare const outsideIn: (node: JSONContent) => string[];

export declare const withoutOutside: (
  node: JSONContent,
  given: string,
) => JSONContent;
