import assert from "node:assert/strict";
import { test } from "node:test";
import { createNarrow } from "../src/editor/narrow.js";
import { createOnlyReading } from "../src/editor/onlyReading.js";
import { turnBySwipe } from "../src/editor/swipes.js";

/** A finger that goes from one place to another, on slides of which the second is shown. */
function draw(
  from,
  to,
  { ms = 200, isOn = true, zoom = 2, on = "slide" } = {},
) {
  const heard = {};
  const shown = [];
  const frame = {
    addEventListener: (name, hear) => {
      heard[name] = hear;
    },
  };
  const core = {
    WordControl: {
      m_nZoomType: zoom,
      m_oDrawingDocument: { SlideCurrent: 1, SlidesCount: 3 },
      GoToPage: (slide) => shown.push(slide),
    },
  };
  turnBySwipe({ core, frame, isOn: () => isOn });
  const finger = ([clientX, clientY]) => [{ clientX, clientY }];
  const target = { closest: () => (on === "small slides" ? {} : null) };
  heard.touchstart({ touches: finger(from), target, timeStamp: 0 });
  heard.touchend({ changedTouches: finger(to), timeStamp: ms });
  return shown;
}

test("a finger to the left shows the next slide, to the right the one before", () => {
  assert.deepEqual(draw([300, 400], [100, 410]), [2]);
  assert.deepEqual(draw([100, 400], [300, 390]), [0]);
});

test("a finger that means something else turns no slide", () => {
  assert.deepEqual(draw([200, 400], [180, 400]), [], "a tap");
  assert.deepEqual(draw([200, 200], [120, 500]), [], "up or down");
  assert.deepEqual(draw([300, 400], [100, 400], { ms: 900 }), [], "selecting");
  assert.deepEqual(draw([300, 400], [100, 400], { zoom: 0 }), [], "enlarged");
  assert.deepEqual(
    draw([300, 400], [100, 400], { isOn: false }),
    [],
    "editing",
  );
  const on = "small slides";
  assert.deepEqual(draw([300, 700], [100, 700], { on }), [], "their row");
});

test("while somebody only reads, nothing is offered that would change the file", () => {
  const field = { inputMode: "" };
  const now = {};
  const set = createOnlyReading({
    kind: "sheet",
    frame: {
      Event,
      dispatchEvent: () => {},
      document: {
        body: {
          classList: {
            toggle: (name, on) => {
              now[name] = on;
            },
          },
        },
        getElementById: () => field,
      },
      SSE: {
        getController: (name) => ({
          SetDisabled: (on) => {
            now[name] = on;
          },
        }),
      },
    },
  });
  set(true);
  assert.deepEqual(now, { "hq-looking": true, DocumentHolder: true });
  assert.equal(field.inputMode, "none");
  set(false);
  assert.deepEqual(now, { "hq-looking": false, DocumentHolder: false });
  assert.equal(field.inputMode, "");
});

test("beside an open panel the small slides go below, and back when there is room", () => {
  const places = [];
  const heard = [];
  const nothing = () => {};
  const frame = {
    innerWidth: 1000,
    addEventListener: (name, hear) => name === "resize" && heard.push(hear),
    document: { body: { classList: { contains: () => false } } },
  };
  const core = {
    asc_SetThumbnailsPosition: (place) => places.push(place),
    zoomFitToPage: nothing,
  };
  const [below, left] = [2, 0];
  createNarrow({ kind: "slides", core, frame });
  for (const width of [900, 500, 480, 900]) {
    frame.innerWidth = width;
    for (const hear of heard) hear();
  }
  // Not at every width in between: people can choose where they want them.
  assert.deepEqual(places, [below, left]);
});
