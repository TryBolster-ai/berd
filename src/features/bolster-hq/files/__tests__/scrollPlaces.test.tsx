import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { cameBack, useScrollPlace } from "../screen/scrollPlaces";

/** Nothing has a height in these tests, so it is given one. */
function withHeights(el: HTMLElement | null, client: number, scroll: number) {
  if (!el) return;
  Object.defineProperty(el, "clientHeight", { value: client });
  Object.defineProperty(el, "scrollHeight", { value: scroll });
}

function File({ id }: { id: string }) {
  const place = useScrollPlace(id);
  return (
    <div
      {...place}
      ref={(el) => {
        withHeights(el, 600, 600);
        place.ref.current = el;
      }}
    >
      <div
        key={id}
        ref={(el) => withHeights(el, 600, 5_000)}
        className="b-scroll"
        data-testid="page"
      />
    </div>
  );
}

const page = () => screen.getByTestId("page");
/** Longer than it takes to look, which happens before the next drawing. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 60)));

it("back goes to where someone was reading, and opening it anew to its top", async () => {
  const { rerender } = render(<File id="long" />);
  await settle();
  page().scrollTop = 1_234;
  fireEvent.scroll(page());

  rerender(<File id="other" />);
  await settle();
  expect(page().scrollTop).toBe(0);

  cameBack("long");
  rerender(<File id="long" />);
  await settle();
  expect(page().scrollTop).toBe(1_234);

  rerender(<File id="other" />);
  await settle();
  rerender(<File id="long" />);
  await settle();
  expect(page().scrollTop).toBe(0);
});
