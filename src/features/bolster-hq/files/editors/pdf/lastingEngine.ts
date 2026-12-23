import { localEngine } from "@embedpdf/engine";
import {
  AbortablePromise,
  type DocumentHandle,
  type OpenInput,
  type OpenOptions,
} from "@embedpdf/engine-core/runtime";

/**
 * The PDF engine for one viewer, which finishes reading before it lets a PDF go.
 *
 * When someone closes a file right after a change, the viewer is gone at once, and its
 * own download with it. Here the PDF stays open behind it until its bytes were read,
 * so that the change can still be saved.
 */
export function createLastingEngine() {
  const open = new Map<string, DocumentHandle>();
  const reading = new Set<Promise<unknown>>();

  const afterReading = (work: () => Promise<void>) =>
    new AbortablePromise<void>((resolve, reject) => {
      Promise.allSettled(reading).then(work).then(resolve, reject);
    });

  return {
    /** For the viewer, which makes one when it starts and ends it when it goes. */
    start: () => {
      const engine = localEngine();
      const openIt = engine.open.bind(engine);
      const destroy = engine.destroy.bind(engine);
      engine.open = ((input: OpenInput, options?: OpenOptions) => {
        const opening = openIt(input, options);
        opening.then(
          (pdf) => {
            open.set(pdf.id, pdf);
            const close = pdf.close.bind(pdf);
            pdf.close = () => {
              open.delete(pdf.id);
              return afterReading(close);
            };
          },
          // Whoever asked hears about it.
          () => {},
        );
        return opening;
      }) as typeof engine.open;
      engine.destroy = () => afterReading(destroy);
      return engine;
    },

    /** The PDF with this id as it is now, also when the viewer goes before it is read. */
    read(id: string): Promise<Uint8Array> {
      const pdf = open.get(id);
      if (!pdf) return Promise.reject(new Error("The PDF is not open"));
      const bytes = pdf.download();
      reading.add(bytes);
      const done = () => void reading.delete(bytes);
      bytes.then(done, done);
      return bytes;
    },
  };
}
export type LastingEngine = ReturnType<typeof createLastingEngine>;
