import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Spot } from "@/shared/api/browser";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { PageView } from "../PageView";
import { closePagesOf, openPage, setWide, usePage } from "../pages";
import { pictureOf } from "../takePagePicture";
import { changed } from "./examples";
import * as app from "./fakeBrowser";

vi.mock("@/shared/api/browser", () => import("./fakeBrowser"));

const { openExternalUrl } = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));
vi.mock("@/features/bolster-hq/platform/bridge", async (original) => ({
  ...(await original<object>()),
  openExternalUrl,
}));

const address = "https://example.com/";
/** Where HQ's screen has the page. jsdom lays nothing out. */
let rect = new DOMRect(500, 40, 640, 700);
/** What is hit at a point. Null is what is meant to be there. */
let onTop: (x: number, y: number) => Element | null = () => null;

beforeEach(() => {
  vi.clearAllMocks();
  app.asked.length = 0;
  rect = new DOMRect(500, 40, 640, 700);
  onTop = () => null;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => rect,
  );
  document.elementFromPoint = (x, y) =>
    onTop(x, y) ?? screen.queryByRole("application");
  URL.createObjectURL = vi.fn(() => "blob:picture");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => act(async () => closePagesOf("c1")));

const spots = () =>
  app.asked.flatMap(([what, , spot]) =>
    what === "place" ? [spot as Spot] : [],
  );
const at = (more: object = {}) => ({
  at: { x: 500, y: 40, width: 640, height: 700, zoom: 1, ...more },
});
const frames = (ms = 60) =>
  act(() => new Promise<void>((done) => setTimeout(done, ms)));

function Desk({ id, isShown = true }: { id: string; isShown?: boolean }) {
  const page = usePage(id);
  return (
    <>
      <textarea aria-label="Message" />
      <DropdownMenu>
        <DropdownMenuTrigger>A menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>An item</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {isShown && page && <PageView id={id} />}
    </>
  );
}

async function shown() {
  const id = openPage("c1", { url: address });
  const desk = render(<Desk id={id} />);
  await frames();
  act(() => app.tell(changed(id, address, { title: "Example" })));
  return { id, ...desk };
}

describe("where the page lies", () => {
  it("lies over its place, follows it, and is put away afterwards", async () => {
    const { id, rerender } = await shown();
    expect(app.asked).toContainEqual(["place", id, at()]);
    app.asked.length = 0;

    await frames();
    expect(app.asked).toEqual([]);

    rect = new DOMRect(700, 40, 440, 700);
    await frames();
    expect(app.asked).toEqual([["place", id, at({ x: 700, width: 440 })]]);

    rerender(<Desk id={id} isShown={false} />);
    await frames();
    expect(spots().at(-1)).toBe("away");
  });

  it("is put away while its place takes no room", async () => {
    await shown();
    rect = new DOMRect(0, 0, 0, 0);
    await frames();
    expect(spots().at(-1)).toBe("away");
  });

  it("sends only the newest place while the app is slower than the hand", async () => {
    await shown();
    let done = () => {};
    app.placeBrowserPage.mockImplementationOnce(async (...more) => {
      app.asked.push(["place", ...more]);
      await new Promise<void>((resolve) => {
        done = resolve;
      });
    });
    app.asked.length = 0;
    for (const width of [600, 560, 520, 480]) {
      rect = new DOMRect(500, 40, width, 700);
      await frames(30);
    }
    done();
    await frames();
    expect(spots()).toEqual([at({ width: 600 }), at({ width: 480 })]);
  });

  it("makes a computer's width fit", async () => {
    const { id } = await shown();
    act(() => setWide(id, true));
    await frames();
    expect(spots().at(-1)).toEqual(at({ zoom: 0.5 }));
    // Wide enough by itself.
    rect = new DOMRect(0, 40, 1600, 700);
    await frames();
    expect(spots().at(-1)).toEqual(at({ x: 0, width: 1600, zoom: 1 }));
  });

  it("lays nothing over HQ for an empty page", async () => {
    const id = openPage("c1", { url: "about:blank" });
    render(<Desk id={id} />);
    await frames();
    expect(app.asked).toEqual([]);
  });
});

describe("something of HQ over the page", () => {
  const dialog = document.createElement("div");

  it("shows a picture before the page is hidden, and takes it away after the page is back", async () => {
    const { id } = await shown();
    app.asked.length = 0;
    onTop = (_x, y) => (y < 200 ? dialog : null);
    const picture = await waitFor(() => {
      const found = document.querySelector("img");
      if (!found) throw new Error("No picture");
      return found;
    });
    expect(app.takePicture).toHaveBeenCalledExactlyOnceWith({ page: id });
    expect(app.asked).toEqual([]);
    fireEvent.load(picture);
    await waitFor(() => expect(spots()).toEqual(["covered"]));
    // What somebody marks is what they see.
    expect(await pictureOf({ page: id })).toBe(
      await app.takePicture.mock.results[0].value,
    );
    expect(app.takePicture).toHaveBeenCalledOnce();

    let isBack = () => {};
    app.placeBrowserPage.mockImplementationOnce(async () => {
      await new Promise<void>((done) => {
        isBack = done;
      });
    });
    onTop = () => null;
    await waitFor(() =>
      expect(app.placeBrowserPage).toHaveBeenLastCalledWith(id, at()),
    );
    await frames();
    expect(document.querySelector("img")).toBeInTheDocument();
    isBack();
    await waitFor(() =>
      expect(document.querySelector("img")).not.toBeInTheDocument(),
    );
  });

  it.each([
    ["never comes", () => new Promise<Blob>(() => {})],
    ["cannot be taken", () => Promise.reject("This page does not answer")],
  ])("hides the page also when the picture %s", async (_, take) => {
    await shown();
    app.takePicture.mockImplementationOnce(take);
    onTop = () => dialog;
    await waitFor(() => expect(spots().at(-1)).toBe("covered"), {
      timeout: 600,
    });
    expect(document.querySelector("img")).not.toBeInTheDocument();
    onTop = () => null;
    await waitFor(() => expect(spots().at(-1)).toEqual(at()));
  });

  it("does not hide it for a menu that is open somewhere else", async () => {
    await shown();
    const before = spots().length;
    onTop = () => document.documentElement;
    await frames(260);
    onTop = () => document.body;
    await frames(260);
    expect(app.takePicture).not.toHaveBeenCalled();
    expect(spots()).toHaveLength(before);
  });

  it("does not show a page for a moment that comes under an open dialog", async () => {
    onTop = () => dialog;
    await shown();
    expect(spots()).toEqual(["covered"]);
    expect(app.takePicture).not.toHaveBeenCalled();
  });
});

describe("the keyboard", () => {
  const message = () => screen.getByRole("textbox", { name: "Message" });

  it("leaves the message box and closes HQ's menus when a page has it", async () => {
    const { id } = await shown();
    message().focus();
    act(() => app.tell({ type: "hasKeyboard", page: id }));
    expect(document.activeElement).toBe(document.body);

    await userEvent.click(screen.getByText("A menu"));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    act(() => app.tell({ type: "hasKeyboard", page: id }));
    await waitFor(() =>
      expect(screen.queryByRole("menu")).not.toBeInTheDocument(),
    );
    await frames();
    expect(document.activeElement).toBe(document.body);
  });

  it("goes to the page when its place is reached, which is called like the page", async () => {
    const { id } = await shown();
    screen.getByRole("application", { name: "Example" }).focus();
    await waitFor(() => expect(app.asked).toContainEqual(["focus", id]));
  });
});

describe("the keyboard of a page that did not open", () => {
  const fail = (id: string) =>
    act(async () =>
      app.tell({
        type: "failed",
        page: id,
        address: "https://down.example/",
        words: "The server did not answer",
      }),
    );

  it("goes to the words about it once the page is put away, and not before", async () => {
    const { id } = await shown();
    act(() => app.tell({ type: "hasKeyboard", page: id }));
    let isAway = (_: undefined) => {};
    app.placeBrowserPage.mockImplementationOnce(
      () => new Promise((done) => (isAway = done)),
    );
    await fail(id);
    await frames();
    // The app takes it from the page only now, and would take it from HQ.
    expect(screen.getByRole("alert")).not.toHaveFocus();
    await act(async () => isAway(undefined));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    await userEvent.tab();
    expect(screen.getByText("Try again").closest("button")).toHaveFocus();
  });

  it("stays with whoever writes somewhere else", async () => {
    const { id } = await shown();
    screen.getByRole("textbox", { name: "Message" }).focus();
    await fail(id);
    await frames();
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveFocus();
  });
});

describe("what is said about a page", () => {
  it("says why it did not open and puts it away, and tries again", async () => {
    const { id } = await shown();
    act(() =>
      app.tell({
        type: "failed",
        page: id,
        address: "https://down.example/a",
        words: "The server did not answer",
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This page did not openThe server did not answer",
    );
    await waitFor(() => expect(spots().at(-1)).toBe("away"));
    await userEvent.click(screen.getByText("Open in my browser"));
    expect(openExternalUrl).toHaveBeenCalledWith("https://down.example/a");
    await userEvent.click(screen.getByText("Try again"));
    expect(app.asked).toContainEqual([
      "move",
      id,
      { to: { url: "https://down.example/a" } },
    ]);
    await waitFor(() => expect(spots().at(-1)).toEqual(at()));
  });

  it("leaves the page in use when it only offered a download", async () => {
    const { id } = await shown();
    const file = "https://example.com/plan.zip";
    act(() => app.tell({ type: "cannotShow", page: id, address: file }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "HQ does not download files",
    );
    expect(screen.getByRole("application")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Open in my browser"));
    expect(openExternalUrl).toHaveBeenCalledWith(file);
    await userEvent.click(screen.getByLabelText("Close this line"));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("says it in the place of a page that is nothing but a download", async () => {
    const id = openPage("c1", { url: "https://example.com/plan.zip" });
    render(<Desk id={id} />);
    await frames();
    const file = "https://files.example/plan.zip";
    act(() => app.tell({ type: "cannotShow", page: id, address: file }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "HQ does not download files",
    );
    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    await userEvent.click(screen.getByText("Open in my browser"));
    expect(openExternalUrl).toHaveBeenCalledWith(file);
  });

  it("says that Google may refuse, only on Google's own sign-in", async () => {
    const { id } = await shown();
    const signIn = "https://accounts.google.com/v3/signin?x=1";
    act(() => app.tell(changed(id, signIn)));
    expect(
      screen.getByText("Google may refuse to sign you in inside an app"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByText("Open in my browser"));
    expect(openExternalUrl).toHaveBeenCalledWith(signIn);
    act(() =>
      app.tell(changed(id, "https://accounts.google.com.evil.example/")),
    );
    expect(screen.queryByText(/Google may refuse/)).not.toBeInTheDocument();
  });
});

it("takes a picture of the part of HQ's own screen that can be seen", async () => {
  rect = new DOMRect(500, -200, 9000, 9000);
  await pictureOf({ element: document.createElement("div") });
  expect(app.takePicture).toHaveBeenCalledWith({
    part: {
      x: 500,
      y: 0,
      width: window.innerWidth - 500,
      height: window.innerHeight,
    },
  });
});
