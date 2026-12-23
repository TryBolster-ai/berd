import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { Anchored } from "../../../../database/ui/Anchored";
import type { OpenPage } from "../types";
import { AddBars } from "./handles/AddBars";
import { ColumnEdges } from "./handles/ColumnEdges";
import { LineHandles } from "./handles/LineHandles";
import { useHandles } from "./handles/useHandles";
import { LineMenu } from "./menu/LineMenu";
import type { Axis } from "./model/grid";
import { leaveCells } from "./step";
import "../../../../database/ui/parts.css";

/** What stands around the table under the mouse, or the one with the caret. */
export function TableOverlay({
  editor,
  page,
}: {
  editor: Editor;
  page: OpenPage;
}) {
  return page.readOnly ? null : <Tools editor={editor} />;
}

function Tools({ editor }: { editor: Editor }) {
  const [isHeld, setHeld] = useState(false);
  const [menu, setMenu] = useState<{ axis: Axis; at: HTMLElement } | null>(
    null,
  );
  const [dragged, setDragged] = useState<Axis | null>(null);
  const about = menu?.axis ?? dragged;
  const at = useHandles(editor, isHeld || about !== null, about);
  const isGone = !at;
  // Someone else may delete the table or the row whose menu is open. The menu is over
  // then, and the next table gets its handles again.
  useEffect(() => {
    if (!isGone) return;
    setMenu(null);
    setDragged(null);
    setHeld(false);
  }, [isGone]);
  if (!at) return null;
  const close = () => {
    setMenu(null);
    leaveCells(editor);
  };
  return (
    <div data-table-tool="">
      <ColumnEdges editor={editor} at={at} onHold={setHeld} />
      <LineHandles
        editor={editor}
        at={at}
        onDrag={setDragged}
        open={menu?.axis ?? null}
        onOpen={(axis, button) => setMenu({ axis, at: button })}
      />
      <AddBars editor={editor} at={at} onHold={setHeld} />
      {menu && (
        <Anchored
          at={menu.at}
          label={menu.axis === "row" ? "Row" : "Column"}
          align={menu.axis === "row" ? "start" : "center"}
          side="bottom"
          onClose={close}
        >
          <LineMenu editor={editor} axis={menu.axis} onClose={close} />
        </Anchored>
      )}
    </div>
  );
}
