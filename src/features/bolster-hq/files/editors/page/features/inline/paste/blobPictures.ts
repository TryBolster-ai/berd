const DATA = /src="data:(image\/(?:png|jpe?g|gif|webp));base64,([^"]+)"/gi;

/**
 * Pictures that are written out in the HTML become ones the page can show until they
 * are uploaded. In a page itself they are never written out, as everyone would load
 * them again with every change.
 */
export const blobPictures = (html: string) =>
  html.replace(DATA, (_all, type: string, data: string) => {
    try {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      return `src="${URL.createObjectURL(new Blob([bytes], { type }))}"`;
    } catch {
      return 'src=""';
    }
  });
