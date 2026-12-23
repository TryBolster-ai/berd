import { type ReactNode, useState } from "react";
import { HqDialog } from "../../../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../../../workflows/fields";
import { Muted, useAction } from "../../parts";
import type { DesignSystem } from "../../types";
import { openSystems, productApi } from "../../useProducts";
import { SystemSelect } from "../SystemSelect";

/** Reading one out of a website or out of code is not offered: HQ cannot do that yet. */
export function NewSystemDialog({
  systems,
  onClose,
}: {
  systems: DesignSystem[];
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [follows, setFollows] = useState(systems.length > 0);
  const [parentId, setParentId] = useState(systems[0]?.id ?? "");
  const { busy, error, run } = useAction();
  const create = () =>
    run(async () => {
      const { system } = await productApi.createSystem({
        name: name.trim(),
        parentId: follows ? parentId : null,
      });
      onClose();
      openSystems(system.id);
    });
  return (
    <HqDialog
      title="New design system"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            onClick={create}
            disabled={busy || !name.trim()}
            className="b-btn b-btn-bolster"
          >
            Create draft
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Labelled label="Name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            className={INPUT_CLASS}
          />
        </Labelled>
        <fieldset className="space-y-2">
          <legend
            className="text-sm font-medium mb-1.5"
            style={{ color: "var(--b-pitch)" }}
          >
            Start from
          </legend>
          {systems.length > 0 && (
            <Choice
              title="One you have"
              help="It follows the original. Change a value and only that value stops following."
              chosen={follows}
              onChoose={() => setFollows(true)}
              end={
                <SystemSelect
                  label="The one it follows"
                  systems={systems}
                  value={parentId}
                  onChange={(id) => {
                    setParentId(id);
                    setFollows(true);
                  }}
                />
              }
            />
          )}
          <Choice
            title="Nothing"
            help="It follows none. Every value is its own, and you change each one yourself."
            chosen={!follows}
            onChoose={() => setFollows(false)}
          />
        </fieldset>
        <Muted className="block">
          It stays a draft and changes nothing until a product uses it. Each
          product picks its design system in its settings.
        </Muted>
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}

function Choice({
  title,
  help,
  chosen,
  onChoose,
  end,
}: {
  title: string;
  help: string;
  chosen: boolean;
  onChoose: () => void;
  end?: ReactNode;
}) {
  return (
    <div
      className="flex items-start gap-3 p-3 rounded-(--b-radius)"
      style={
        chosen
          ? {
              background: "var(--b-blueprint-50)",
              border: "1px solid var(--b-blueprint)",
            }
          : { border: "1px solid var(--b-line-card)" }
      }
    >
      <label className="flex-1 min-w-0 flex items-start gap-3 cursor-pointer">
        <input
          type="radio"
          name="start-from"
          checked={chosen}
          onChange={onChoose}
          className="mt-0.5"
          style={{ accentColor: "var(--b-check)" }}
        />
        <span className="space-y-0.5">
          <span
            className="block text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            {title}
          </span>
          <Muted className="block">{help}</Muted>
        </span>
      </label>
      {end}
    </div>
  );
}
