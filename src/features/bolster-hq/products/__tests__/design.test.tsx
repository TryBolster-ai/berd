import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mark } from "../../markup/marks";
import { toCanvas, zoomAt } from "../../markup/view";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { describeMarks, inWords } from "../design/canvas/describeMarks";
import { drawPicture } from "../design/canvas/drawPicture";
import { layOut } from "../design/canvas/layout";
import { DesignBoard } from "../design/DesignBoard";
import { DesignTab } from "../design/DesignTab";
import { editDraft, useDrafts } from "../drafts";
import { SystemsPage } from "../design/SystemsPage";
import { contrast, readOn } from "../design/systems/contrast";
import { systemCss } from "../design/systems/systemCss";
import type {
  Change,
  DesignSystem,
  Mockup,
  Product,
  ProductDetail,
  ProductsHome,
  Screen,
  SystemValues,
} from "../types";
import { useProducts } from "../useProducts";

const { server } = vi.hoisted(() => ({ server: vi.fn() }));
vi.mock("../../platform/bridge", async (original) => ({
  ...(await original<typeof import("../../platform/bridge")>()),
  callHqServer: server,
}));
// The test page has no canvas to draw on. What is on the picture is checked by eye.
vi.mock("../design/canvas/drawPicture", () => ({
  drawPicture: vi.fn(),
}));

const values: SystemValues = {
  colours: {
    Card: { light: "#ffffff", dark: "#242123" },
    Text: { light: "#1c1a1b", dark: "#f4f3f4" },
    "Muted text": { light: "#9e979b", dark: "#c3bec1" },
  },
  type: { "Page title": "20px" },
  shape: { "Card corner": "12px" },
};
const system = (
  id: string,
  more: Partial<DesignSystem> = {},
): DesignSystem => ({
  id,
  name: `Look ${id}`,
  parentId: null,
  own: values,
  values,
  rules: "",
  isDefault: false,
  usedBy: [],
  updatedAt: "",
  ...more,
});
const shown = (id: string, more: Partial<Screen> = {}): Screen => ({
  id,
  name: `Screen ${id}`,
  position: 1,
  desktopPicture: null,
  phonePicture: null,
  picturedAt: null,
  ...more,
});
const mockup = (
  seriesId: string,
  version = 1,
  more: Partial<Mockup> = {},
): Mockup => ({
  id: `${seriesId}${version}`,
  seriesId,
  version,
  screenId: "one",
  changeId: null,
  title: `Idea ${seriesId}`,
  note: `Note ${version}`,
  desktopHtml: `<p>${seriesId}${version} wide</p>`,
  phoneHtml: `<p>${seriesId}${version} small</p>`,
  systemId: "base",
  isBaseline: false,
  turnedDown: false,
  createdAt: `2026-12-0${version}T09:00:00Z`,
  ...more,
});
const product = {
  id: "p1",
  name: "Visits",
  handle: "visits",
  stage: "on",
  settings: { designSystemId: "base" },
  mayDecide: true,
} as Product;
const detail = (more: Partial<ProductDetail>) =>
  ({
    product,
    screens: [shown("one")],
    mockups: [],
    changes: [],
    busy: null,
    ...more,
  }) as ProductDetail;

const sentTo = (path: string) =>
  server.mock.calls.filter(([, p]) => p.endsWith(path)).map(([, , b]) => b);

beforeEach(() => {
  server
    .mockReset()
    .mockImplementation(async (_method: string, path: string) =>
      path.endsWith("/products")
        ? useProducts.getState().home
        : { blob: { id: "drawing" } },
    );
  vi.mocked(drawPicture)
    .mockReset()
    .mockResolvedValue(new Blob(["x"], { type: "image/png" }));
  // The parts of a browser that the test page leaves out.
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:picture");
  URL.revokeObjectURL = vi.fn();
  useDrafts.setState({}, true);
  useProducts.setState({
    home: { products: [product], systems: [system("base")] } as ProductsHome,
    details: {},
    place: { page: "all" },
  });
});

describe("a design system in a mock-up", () => {
  it("becomes variables, and no value can end the style tag or eat the next one", () => {
    const css = systemCss(
      {
        colours: {
          "Muted text": { light: "#6b6467", dark: "#c3bec1" },
          Bad: { light: "red</style><script>x", dark: "" },
          Open: { light: 'rgb("', dark: "" },
          Far: { light: "url(https://example.test/x.png)", dark: "" },
        },
        type: { "Page title": "20px; } body { display: none" },
        shape: { "Card corner": "12px" },
      },
      false,
    );
    expect(css).toContain("--colour-muted-text: #6b6467;");
    expect(css).toContain("--shape-card-corner: 12px;");
    expect(css).not.toMatch(/--colour-(open|far)/);
    expect(css).not.toContain("<");
    expect(css.match(/[{}]/g)).toEqual(["{", "}"]);
    expect(systemCss(values, true)).toContain("--colour-text: #f4f3f4;");
  });
});

describe("the canvas", () => {
  it("shows mock-ups closed off, the newest version of each and none turned down", async () => {
    render(
      <DesignTab
        detail={detail({
          mockups: [
            mockup("a", 1),
            mockup("a", 2),
            mockup("b", 1, { turnedDown: true }),
            mockup("today", 1, { isBaseline: true }),
          ],
        })}
      />,
    );
    const pages = () =>
      [...document.querySelectorAll("iframe")].map((frame) => {
        expect(frame).toHaveAttribute("sandbox", "");
        const page = frame.getAttribute("srcdoc") ?? "";
        expect(page.indexOf("default-src 'none'")).toBeGreaterThan(0);
        expect(page).not.toMatch(/script-src|https?:/);
        return page.match(/<p>(.*)<\/p>/)?.[1];
      });
    expect(pages()).toEqual([
      "today1 wide",
      "today1 small",
      "a2 wide",
      "a2 small",
    ]);
    expect(screen.getByText(/Drawn from the code/)).toBeInTheDocument();
    expect(screen.getByText("1 older")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "1 turned down" }),
    );
    expect(pages()).toContain("b1 wide");
  });

  it("moves with the wheel, also when it came with the first screen", () => {
    const { rerender } = render(<DesignTab detail={detail({ screens: [] })} />);
    rerender(<DesignTab detail={detail({})} />);
    const canvas = screen.getByRole("application");
    const before = canvas.style.backgroundPosition;
    // False when something took the wheel for itself, so that the page does not scroll.
    expect(fireEvent.wheel(canvas, { deltaY: 40 })).toBe(false);
    expect(canvas.style.backgroundPosition).not.toBe(before);
  });

  it("zooms around the pointer", () => {
    const at = { x: 300, y: 200 };
    const before = { x: 40, y: -10, zoom: 1 };
    const after = zoomAt(before, 2.5, at);
    expect(after.zoom).toBe(2.5);
    expect(toCanvas(after, at)).toEqual(toCanvas(before, at));
    expect(zoomAt(before, 900, at).zoom).toBe(5);
  });

  it("says in words what a mark points at, with the note that stands next to it", () => {
    const layout = layOut([shown("one")], [mockup("a")], {
      turnedDownOf: new Set(),
    });
    const { desktop } = layout.rows[0].mockups[0];
    const marks: Mark[] = [
      {
        kind: "box",
        box: { x: desktop.x + 10, y: desktop.y + 10, width: 40, height: 20 },
        scale: 1,
      },
      {
        kind: "note",
        at: { x: desktop.x + 60, y: desktop.y + 12 },
        text: "Show the end too",
        scale: 1,
      },
      { kind: "note", at: { x: 5000, y: 5000 }, text: "Alone", scale: 1 },
    ];
    expect(describeMarks(marks, layout).map(inWords)).toEqual([
      'Box on "Idea a", desktop, near the top left: Show the end too',
      'Note next to "Idea a": Alone',
    ]);
  });
});

describe("a drawing", () => {
  const drawABox = () => {
    fireEvent.click(screen.getByRole("button", { name: "Pen" }));
    fireEvent.click(screen.getByRole("button", { name: "Box" }));
    // On the mock-up, which starts at 509, 26. The test page has no pointer events, and a
    // mouse event by that name carries all that is read here.
    for (const [type, clientX, clientY] of [
      ["pointerdown", 520, 40],
      ["pointermove", 560, 60],
      ["pointerup", 580, 70],
    ] as const)
      fireEvent(
        screen.getByTestId("drawing"),
        new MouseEvent(type, { bubbles: true, clientX, clientY }),
      );
  };

  it("goes with the message as a picture and in words, and then is gone", async () => {
    render(<DesignTab detail={detail({ mockups: [mockup("a")] })} />);
    drawABox();
    expect(screen.getByText("Your drawing")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Say what to change/), "Fix it");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(sentTo("/p1/messages")).toEqual([
      {
        text: "Fix it",
        pictureIds: ["drawing"],
        marks: ['Box on "Idea a", desktop, near the top left'],
        seriesId: "a",
        screenId: "one",
      },
    ]);
    await waitFor(() =>
      expect(screen.queryByText("Your drawing")).not.toBeInTheDocument(),
    );
  });

  it("goes before a picture that was added to it", async () => {
    editDraft("p1:design", () => ({ pictureId: "added" }));
    render(<DesignTab detail={detail({ mockups: [mockup("a")] })} />);
    drawABox();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(sentTo("/p1/messages")[0].pictureIds).toEqual(["drawing", "added"]);
  });

  it("stays, with nothing sent, when no picture can be made of it", async () => {
    vi.mocked(drawPicture).mockRejectedValue(new Error("no canvas"));
    render(<DesignTab detail={detail({ mockups: [mockup("a")] })} />);
    drawABox();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /nothing was sent/,
    );
    expect(server).not.toHaveBeenCalled();
    expect(screen.getByText("Your drawing")).toBeInTheDocument();
  });
});

describe("the mock-up that is open", () => {
  const change = {
    id: "c1",
    productId: "p1",
    status: "plan",
    title: "Ask earlier",
    plan: { why: "People forget it" },
  } as Change;
  const withPlan = (mayDecide: boolean) =>
    detail({
      product: { ...product, mayDecide },
      changes: [change],
      mockups: [
        mockup("a", 1, { changeId: "c1" }),
        mockup("a", 2, { changeId: "c1" }),
      ],
    });

  it("lets only people who decide start building", async () => {
    const { rerender } = render(
      <DesignTab detail={withPlan(false)} seriesId="a" />,
    );
    expect(screen.getByText("People forget it")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Build it" })).toBeNull();
    rerender(<DesignTab detail={withPlan(true)} seriesId="a" />);
    await userEvent.click(screen.getByRole("button", { name: "Build it" }));
    expect(sentTo("/changes/c1/build")).toHaveLength(1);
  });

  it("is not called built when another one was built instead", async () => {
    render(
      <DesignTab
        detail={detail({
          changes: [{ ...change, status: "live" }],
          mockups: [
            mockup("a", 1, { changeId: "c1", turnedDown: true }),
            mockup("b", 1, { changeId: "c1" }),
          ],
        })}
        seriesId="a"
      />,
    );
    expect(screen.getAllByText("Built. Customers have it")).toHaveLength(1);
    expect(screen.getByText(/^Drawn by @visits/)).toBeInTheDocument();
  });

  it("offers to build nothing from one that was turned down", async () => {
    render(
      <DesignTab
        detail={detail({
          changes: [change],
          mockups: [mockup("a", 1, { changeId: "c1", turnedDown: true })],
        })}
        seriesId="a"
      />,
    );
    expect(screen.getByText("Drawn for: Ask earlier")).toBeInTheDocument();
    expect(screen.queryByText("People forget it")).toBeNull();
    expect(screen.queryByRole("button", { name: "Build it" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open the change" }),
    ).toBeInTheDocument();
  });

  it("shows an older version when asked", async () => {
    render(<DesignTab detail={withPlan(true)} seriesId="a" />);
    await userEvent.click(screen.getByRole("button", { name: /Version 1/ }));
    expect(
      document.querySelector('iframe[srcdoc*="a1 wide"]'),
    ).toBeInTheDocument();
  });
});

describe("the canvas beside the conversation of a change", () => {
  const change = {
    id: "c1",
    productId: "p1",
    status: "coding",
    title: "Ask earlier",
  } as Change;
  const open = (seriesId?: string) => {
    const onOpenSeries = vi.fn();
    const onOpenChat = vi.fn();
    render(
      <>
        <p>What was said</p>
        <DesignBoard
          detail={detail({
            changes: [change],
            mockups: [mockup("a", 1, { changeId: "c1" }), mockup("b")],
          })}
          seriesId={seriesId}
          onOpenSeries={onOpenSeries}
          onOpenChat={onOpenChat}
          isBeside
        />
      </>,
    );
    return { onOpenSeries, onOpenChat };
  };
  /** Whether the canvas took it, and the page did not scroll. */
  const pressSpace = (on: Element, repeat = false) =>
    !fireEvent.keyDown(on, { code: "Space", repeat });

  it("says what was pressed and stays where it is", async () => {
    const { place } = useProducts.getState();
    const { onOpenSeries, onOpenChat } = open("a");
    expect(
      screen.getByText("Part of the change: Ask earlier"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Open the change" }),
    ).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Mock-up: Idea b" }),
    );
    expect(onOpenSeries).toHaveBeenLastCalledWith("b");
    await userEvent.type(screen.getByLabelText(/Say what to change/), "Fix it");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Open the chat" }),
    );
    expect(onOpenChat).toHaveBeenCalledOnce();
    expect(useProducts.getState().place).toBe(place);
  });

  it("puts what is open below the canvas when it is narrow itself, whatever the window", () => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(380);
    // Also when its first screen comes later.
    const { rerender } = render(<DesignTab detail={detail({ screens: [] })} />);
    rerender(<DesignTab detail={detail({})} />);
    expect(
      screen.getByRole("complementary", { name: "What is open" }).parentElement,
    ).toHaveClass("flex-col");
    vi.restoreAllMocks();
  });

  it("goes on with what was begun on the Design tab", () => {
    editDraft("p1:design", () => ({ text: "Half a sent" }));
    open();
    expect(screen.getByLabelText(/Say what to change/)).toHaveValue(
      "Half a sent",
    );
  });

  it("leaves the space bar to the conversation until the pointer is on it", () => {
    open();
    const said = screen.getByText("What was said");
    const canvas = screen.getByRole("application");
    expect(pressSpace(said)).toBe(false);
    // Held on while the pointer goes over the canvas, it goes on scrolling.
    fireEvent.pointerEnter(canvas);
    expect(pressSpace(said, true)).toBe(false);
    fireEvent.keyUp(said, { code: "Space" });

    expect(pressSpace(said)).toBe(true);
    expect(canvas).toHaveClass("cursor-grab");
    fireEvent.pointerLeave(canvas);
    expect(pressSpace(said, true)).toBe(true);
    fireEvent.keyUp(said, { code: "Space" });
    expect(canvas).not.toHaveClass("cursor-grab");

    expect(pressSpace(said)).toBe(false);
    expect(pressSpace(canvas)).toBe(true);
  });

  it("types a space in a field, also with the pointer on the canvas", () => {
    open();
    fireEvent.pointerEnter(screen.getByRole("application"));
    expect(pressSpace(screen.getByLabelText(/Say what to change/))).toBe(false);
  });
});

describe("design systems", () => {
  const child = system("child", {
    parentId: "base",
    usedBy: ["Visits"],
    own: {
      colours: { Text: { light: "#111111", dark: "#eeeeee" } },
      shape: { "Card corner": "4px" },
    },
  });
  const open = () => {
    useProducts.setState({
      home: {
        products: [product],
        systems: [system("base"), child],
      } as ProductsHome,
    });
    render(<SystemsPage systemId="child" />);
  };

  it("measures text on what it is written on", () => {
    expect(contrast("#000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("var(--x)", "#fff")).toBeNull();
    expect(
      readOn("Button text", { ...values.colours, Button: values.colours.Card }),
    ).toBe("Button");
    expect(readOn("Muted text", values.colours)).toBe("Card");
    expect(readOn("Card", values.colours)).toBeNull();
  });

  it("saves a colour with everything else that is its own, or follows again", async () => {
    open();
    expect(screen.getByText("Hard to read, 2.8 to 1")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Muted text" }));
    const editor = within(screen.getByRole("region", { name: "Muted text" }));
    const light = editor.getByRole("textbox", { name: "Light" });
    await userEvent.clear(light);
    await userEvent.type(light, "#555555");
    await userEvent.click(editor.getByRole("button", { name: "Save" }));
    expect(sentTo("/systems/child")).toEqual([
      {
        own: {
          colours: {
            ...child.own.colours,
            "Muted text": { light: "#555555", dark: "#c3bec1" },
          },
          shape: child.own.shape,
        },
      },
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Text" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Follow Look base" }),
    );
    expect(sentTo("/systems/child")[1]).toEqual({
      own: { colours: {}, shape: child.own.shape },
    });
  });

  it("can only be looked at by people who decide on nothing that uses it", () => {
    act(() =>
      useBolsterHqStore.setState({
        serverAuthenticated: true,
        currentUserId: "nobody",
      }),
    );
    open();
    expect(screen.getByRole("rowheader", { name: "Text" })).toBeInTheDocument();
    for (const name of [/^Change/, "Rename", "Remove", "New design system"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    act(() => useBolsterHqStore.setState({ serverAuthenticated: false }));
  });
});

describe("sidebar Design mode beside a coding conversation", () => {
  it("routes empty-canvas design requests, canvas feedback, and Build in code straight to the coding agent", async () => {
    const onSendToCodingAgent = vi.fn();
    const { rerender } = render(
      <DesignBoard
        detail={detail({ screens: [], mockups: [] })}
        onOpenSeries={vi.fn()}
        onOpenChat={vi.fn()}
        onSendToCodingAgent={onSendToCodingAgent}
        isBeside
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Design screens with agent" }),
    );
    expect(onSendToCodingAgent).toHaveBeenCalledWith(
      expect.stringContaining("design_canvas_draw"),
    );

    // Infinite canvas + Design System selector are always available, defaulting to the stored system.
    expect(screen.getByRole("application")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Canvas design system" }),
    ).toHaveValue("base");

    onSendToCodingAgent.mockClear();
    rerender(
      <DesignBoard
        detail={detail({
          screens: [shown("one")],
          mockups: [mockup("s1", 1)],
        })}
        seriesId="s1"
        onOpenSeries={vi.fn()}
        onOpenChat={vi.fn()}
        onSendToCodingAgent={onSendToCodingAgent}
        isBeside
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Build in code" }),
    );
    expect(onSendToCodingAgent).toHaveBeenCalledWith(
      expect.stringContaining("Idea s1"),
    );
  });
});
