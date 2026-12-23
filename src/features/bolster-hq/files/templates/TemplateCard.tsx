import type { ReactNode } from "react";
import { FaIcon } from "../../components/FaIcon";
import { FileMenuButton } from "../drive/FileMenu";
import { usePersonName } from "../drive/fileFacts";
import { PageLook } from "../previews/looks/PageLook";
import { PreviewLook } from "../previews/PreviewLook";
import { type HqFile, titleOf } from "../types";
import { useIsCopying } from "./actions";
import { BoardLook } from "./BoardLook";
import type { ReadyTemplate, Template } from "./types";
import "../previews/previews.css";

/** One template, with a look at it. A click starts from it, wherever it shows.
    @param isManaged gives those of the company their menu, to change them */
export function TemplateCard({
  template,
  isManaged = false,
  onPick,
}: {
  template: Template;
  isManaged?: boolean;
  onPick: (id: string, title: string) => void;
}) {
  if (template.is === "ready") {
    const { ready } = template;
    return (
      <Card
        id={ready.id}
        title={ready.title}
        about={ready.about}
        look={<ReadyLook ready={ready} />}
        onPick={onPick}
      />
    );
  }
  const { file } = template;
  return (
    <Card
      id={file.id}
      title={titleOf(file)}
      about={<Whose file={file} />}
      look={<PreviewLook file={file} />}
      menu={isManaged && <FileMenuButton files={[file]} small />}
      onPick={onPick}
    />
  );
}

function Card({
  id,
  title,
  about,
  look,
  menu,
  onPick,
}: {
  id: string;
  title: string;
  about: ReactNode;
  look: ReactNode;
  menu?: ReactNode;
  onPick: (id: string, title: string) => void;
}) {
  const isCopying = useIsCopying(id);
  return (
    <li className="b-template" aria-busy={isCopying}>
      <div className="b-template-look">{look}</div>
      <div className="flex items-start gap-1 px-3 pt-2 pb-2.5">
        <div className="min-w-0 flex-1">
          {/* It covers the whole card, and a screen reader hears one button by name. */}
          <button
            type="button"
            className="b-template-pick"
            onClick={() => onPick(id, title)}
          >
            {title}
          </button>
          <div className="b-template-about">{about}</div>
        </div>
        {menu && <div className="relative -mr-1.5">{menu}</div>}
      </div>
    </li>
  );
}

function ReadyLook({ ready }: { ready: ReadyTemplate }) {
  return (
    <div className="b-look" aria-hidden="true" inert>
      {ready.kind === "database" ? (
        <BoardLook file={ready} columns={ready.props.columns} />
      ) : (
        <PageLook file={ready} lines={ready.lines} />
      )}
    </div>
  );
}

/** Who made it, and whether anyone else can use it. */
function Whose({ file }: { file: HqFile }) {
  const nameOf = usePersonName();
  return (
    <>
      By {nameOf(file.ownerId)}
      {file.everyone === null && (
        <span className="whitespace-nowrap">
          {" · "}
          <FaIcon name="lock" className="mr-1 inline h-2.5 w-2.5" />
          Private
        </span>
      )}
    </>
  );
}
