/* A click anywhere in a place for text starts writing there, as in Google Slides and
   PowerPoint. In the editor only its lines took one. So below a short text there was a
   large part of the slide where a click did nothing, and the place could not be found.

   Something that lies on top of the place still gets the click first. In a show nothing
   changes, a click goes on to the next slide. */

export function clickIntoPlaces({ frame }) {
  const shape = frame.AscFormat.CShape.prototype;
  const { hitInTextRect: isOnLines } = shape;
  shape.hitInTextRect = function (x, y) {
    if (isOnLines.call(this, x, y)) return true;
    return (
      this.isPlaceholder() &&
      !this.getDrawingObjectsController?.()?.isSlideShow() &&
      this.hitInTextRectWord(x, y)
    );
  };
}
