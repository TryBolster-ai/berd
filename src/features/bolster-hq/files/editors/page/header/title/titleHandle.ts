import { perEditor } from "../../features/inline/common/perEditor";

/** What the text can ask of the name above it. Null while there is none that can be
    written in. */
export const titleHandle = perEditor<{
  title: {
    /** The name as it is typed now. */
    read: () => string;
    /** Changes the name, as if it was typed. */
    write: (name: string) => void;
    /** Goes to the end of the name, or to a place in it. */
    focus: (caret?: number) => void;
  } | null;
}>(() => ({ title: null }));
