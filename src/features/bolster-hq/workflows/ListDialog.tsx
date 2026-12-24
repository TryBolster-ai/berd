import { useState } from "react";
import { HqDialog } from "../components/HqDialog";
import { ErrorText, errorMessage, INPUT_CLASS, Labelled } from "./fields";
import { FieldsEditor } from "./InputFields";
import type { HqList, ListField } from "./types";
import { workflowApi } from "./useWorkflows";

/** A form that adds something and stays open, with the reason, when that fails. */
export function AddDialog({
  title,
  onClose,
  onAdd,
  ready = true,
  children,
}: {
  title: string;
  onClose: () => void;
  onAdd: () => Promise<void>;
  /** False while something has to be done first, which the form then asks for. */
  ready?: boolean;
  children: React.ReactNode;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <HqDialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !ready}
            onClick={() => {
              setBusy(true);
              onAdd().catch((err) => {
                setError(errorMessage(err));
                setBusy(false);
              });
            }}
            className="b-btn b-btn-bolster"
          >
            Add
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {children}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}

/** Makes a list in a channel. Everyone in that channel can see and change it. */
export function ListDialog({
  channelId,
  channels,
  onClose,
  onAdded,
}: {
  channelId: string;
  /** To choose from, when it is not made from inside a channel. */
  channels?: { id: string; name: string }[];
  onClose: () => void;
  onAdded: (list: HqList) => void;
}) {
  const [name, setName] = useState("");
  const [inChannel, setInChannel] = useState(channelId);
  const [fields, setFields] = useState<ListField[]>([
    { key: "name", label: "Name", type: "text" },
    {
      key: "status",
      label: "Status",
      type: "select",
      options: ["To do", "In progress", "Done"],
    },
  ]);
  return (
    <AddDialog
      title="New list"
      onClose={onClose}
      onAdd={async () =>
        onAdded(
          await workflowApi.createList({ name, channelId: inChannel, fields }),
        )
      }
    >
      <Labelled label="Name">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT_CLASS}
        />
      </Labelled>
      {channels && (
        <Labelled
          label="Channel"
          help="Everyone in this channel can see the list and change it."
        >
          <select
            value={inChannel}
            onChange={(e) => setInChannel(e.target.value)}
            className={INPUT_CLASS}
          >
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Labelled>
      )}
      <FieldsEditor label="Columns" fields={fields} onChange={setFields} />
    </AddDialog>
  );
}
