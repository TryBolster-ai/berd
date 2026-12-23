import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fileApi } from "../api";
import { createShow } from "../editors/office/show";
import type { Stage } from "../editors/office/stage";
import { withPictures } from "../editors/office/stepPictures";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";

afterEach(() => {
  vi.restoreAllMocks();
});

const file = { id: "file-1", title: "Costs", kind: "sheet" } as HqFile;

test("a step gets the picture and not only its id", async () => {
  const picture = new Blob(["x"], { type: "image/png" });
  const bytes = vi.spyOn(fileApi, "bytes").mockResolvedValue(picture);
  const steps = [
    { do: "addSlide", layout: "Title only" },
    { do: "addPicture", slide: 1, picture: "file-9" },
  ];
  expect(await withPictures(steps)).toEqual([
    steps[0],
    { do: "addPicture", slide: 1, picture },
  ]);
  expect(bytes).toHaveBeenCalledExactlyOnceWith("file-9");
});

test("only a picture that the person can open gets into a file", async () => {
  useFiles.setState({ files: { [file.id]: file } });
  const step = [{ do: "addPicture", slide: 1, picture: file.id }];
  const bytes = vi.spyOn(fileApi, "bytes");
  bytes.mockResolvedValue(new Blob(["a,b"], { type: "text/csv" }));
  await expect(withPictures(step)).rejects.toThrow("Costs is not a picture.");
  bytes.mockRejectedValue(new Error("404"));
  await expect(withPictures(step)).rejects.toThrow("could not be opened");
});

/** What the browser says has the whole screen. */
let whole: Element | null = null;
const screenChanges = (to: Element | null) => {
  whole = to;
  document.dispatchEvent(new Event("fullscreenchange"));
};

function showing(requestFullscreen: () => Promise<void>) {
  const element = Object.assign(document.createElement("iframe"), {
    requestFullscreen,
  });
  const tell = vi.fn();
  const fill = vi.fn();
  const show = createShow({
    kind: "slides",
    stage: { fill } as unknown as Stage,
    now: () => ({ element, frame: { tell } as never }),
  });
  return { show, element, tell, fill };
}

beforeEach(() => {
  whole = null;
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => whole,
  });
  document.exitFullscreen = vi.fn(async () => screenChanges(null));
});

test("a show gets the whole screen and gives it back when it is over", async () => {
  const { show, element, tell, fill } = showing(async () =>
    screenChanges(element),
  );
  await show.present();
  expect(tell.mock.calls).toEqual([["present", true]]);
  expect(fill).not.toHaveBeenCalledWith(true);
  show.over();
  expect(document.exitFullscreen).toHaveBeenCalledOnce();
  show.remove();
});

test("Esc on a whole screen ends the show, and the next one can start", async () => {
  const { show, element, tell } = showing(async () => screenChanges(element));
  await show.present();
  screenChanges(null);
  expect(tell).toHaveBeenLastCalledWith("present", false);
  await show.present();
  expect(tell).toHaveBeenLastCalledWith("present", true);
  show.remove();
});

test("without a whole screen the show takes the window", async () => {
  const { show, tell, fill } = showing(() => Promise.reject(new Error("no")));
  await show.present();
  expect(fill).toHaveBeenLastCalledWith(true);
  expect(tell).toHaveBeenCalledWith("present", true);
  show.over();
  expect(fill).toHaveBeenLastCalledWith(false);
  show.remove();
});
