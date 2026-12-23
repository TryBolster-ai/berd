/**
 * Puts a small picture into an `<img>`. Call what it gives back when the element is gone
 * or shows another one.
 *
 * Every element has an address of its own. They used to share one, which was let go when
 * the tab had too many previews: that broke pictures that had just come back into sight.
 *
 * The address stays for as long as the picture shows, not only until it has loaded: a
 * card that is dragged is a copy of the one on the screen, and Safari loads the picture
 * in it again.
 */
export function showIn(img: HTMLImageElement, data: Blob): () => void {
  const url = URL.createObjectURL(data);
  let isLoading = true;
  let isLeft = false;
  const settle = () => {
    img.removeEventListener("load", settle);
    img.removeEventListener("error", settle);
    isLoading = false;
    if (isLeft) URL.revokeObjectURL(url);
  };
  img.addEventListener("load", settle);
  img.addEventListener("error", settle);
  img.src = url;
  return () => {
    isLeft = true;
    // A tile that only flew past is still loading, and would say that it cannot. When
    // another picture took its place, that one's loading ends this.
    if (!isLoading) URL.revokeObjectURL(url);
  };
}
