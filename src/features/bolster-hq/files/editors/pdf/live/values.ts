import type { Viewer } from "@embedpdf/viewer-react";
import type { FieldValue } from "../viewerTypes";

export type Values = Record<string, FieldValue>;

/**
 * What is filled in on the form, between this viewer and the others. The newest value
 * of a field counts. Fields that a form works out by itself come along, so everyone
 * sees the same numbers.
 */
export function createValues(onMine: (values: Values) => void) {
  let viewer: Viewer | null = null;
  /** What came before the pages were there. */
  let early: Values = {};
  let filling = 0;
  /** Everything this person filled in since the bytes were opened. */
  let mine: Values = {};

  const fill = async (values: Values) => {
    const form = viewer?.tryGet("form");
    if (!form || Object.keys(values).length === 0) return;
    filling += 1;
    try {
      await form.importValues(values);
    } finally {
      filling -= 1;
    }
  };

  return {
    /** Call when someone fills something in, or a value from others does. */
    changed(field: string, value: FieldValue) {
      if (filling) return;
      mine[field] = value;
      onMine({ [field]: value });
    },
    async take(values: Values) {
      if (viewer) return fill(values);
      early = { ...early, ...values };
    },
    /** Other bytes are about to be opened. */
    reopen() {
      viewer = null;
      mine = {};
      early = {};
    },
    async opened(now: Viewer) {
      viewer = now;
      const values = early;
      early = {};
      await fill(values);
    },
    all: () => mine,
  };
}
