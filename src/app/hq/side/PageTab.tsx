import { nameForAgent } from "../browser/address";
import { BrowserBar } from "../browser/BrowserBar";
import { PageView } from "../browser/PageView";
import { hasNothingToShow, isEmpty } from "../browser/page";
import { usePage } from "../browser/pages";
import { Markable } from "./Markable";
import { OpenLinksHere } from "./OpenLinksHere";

/** A web page that somebody opened, with everything a browser has. */
export function PageTab({ id }: { id: string }) {
  const page = usePage(id);
  if (!page) return null;
  // There is nothing to draw on before something has arrived.
  const isShown = !isEmpty(page) && !hasNothingToShow(page);
  return (
    <>
      <BrowserBar id={id} menu={<OpenLinksHere />} />
      {isShown ? (
        <Markable of={nameForAgent(page.address)} pageId={id}>
          <PageView id={id} />
        </Markable>
      ) : (
        <PageView id={id} />
      )}
    </>
  );
}
