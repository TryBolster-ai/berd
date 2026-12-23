import type { ReactNode } from "react";
import { FaIcon } from "../../components/FaIcon";
import { TemplateCard } from "./TemplateCard";
import type { Template } from "./types";
import type { Templates } from "./useTemplates";
import "./templates.css";

/**
 * The company's templates and then those that come with HQ. The company's go first, as
 * they say how things are done here.
 *
 * @param isManaged with a menu on those of the company
 * @param query what was searched for, to say that nothing fits
 * @param none stands in place of the company's when there are none
 */
export function TemplateCards({
  templates: { own, ready, problem },
  isManaged = false,
  query = "",
  none,
  onPick,
}: {
  templates: Templates;
  isManaged?: boolean;
  query?: string;
  none?: ReactNode;
  onPick: (id: string, title: string) => void;
}) {
  const isSearch = query.trim() !== "";
  if (isSearch && own.length === 0 && ready?.length === 0)
    return (
      <p role="status" className="b-template-note py-10 text-center">
        No template by that name.
      </p>
    );
  const list = (templates: Template[]) => (
    <ul className="b-templates">
      {templates.map((t) => (
        <TemplateCard
          key={t.is === "file" ? t.file.id : t.ready.id}
          template={t}
          isManaged={isManaged}
          onPick={onPick}
        />
      ))}
    </ul>
  );
  return (
    <div className="space-y-6">
      {(own.length > 0 || (none && !isSearch)) && (
        <section aria-label="Your company's templates">
          <h2 className="b-eyebrow pb-2">Your company</h2>
          {own.length > 0
            ? list(own.map((file) => ({ is: "file", file })))
            : none}
        </section>
      )}
      {(ready === null || ready.length > 0) && (
        <section aria-label="Templates that come with HQ">
          <h2 className="b-eyebrow pb-2">Ready to use</h2>
          {ready ? (
            list(ready.map((t) => ({ is: "ready", ready: t })))
          ) : problem ? (
            <p className="b-template-note">{problem}</p>
          ) : (
            <FaIcon
              name="refresh"
              spin
              className="h-4 w-4"
              style={{ color: "var(--b-pitch-500)" }}
            />
          )}
        </section>
      )}
    </div>
  );
}
