import "@tiptap/core";

/* What other parts of the editor can ask of pictures, files and links shown as
   blocks. Pasting uses them, and so does the "/" menu. */

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pageMedia: {
      /** Uploads files into the page. Each shows where it will be right away. */
      putFiles: (files: File[], at?: number) => ReturnType;
      /** A card with the title and picture of a website, in place of `range`. */
      putBookmark: (url: string, range?: Range) => ReturnType;
      /** A video, map or design of another website, in place of `range`. */
      putEmbed: (url: string, range?: Range) => ReturnType;
      /** A picture of a website. The page gets its own copy of it. */
      putWebPicture: (url: string, at?: number) => ReturnType;
      /** Turns the selected text into a formula, or starts an empty one. */
      putFormula: () => ReturnType;
    };
  }
}
