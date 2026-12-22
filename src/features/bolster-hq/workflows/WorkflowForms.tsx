import { useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { ErrorText, errorMessage, FieldInput } from "./fields";
import type { ListField, Workflow } from "./types";
import { useWorkflows, workflowApi } from "./useWorkflows";

/** A button for each form in the channel, beside the message box. */
export function WorkflowForms({ channelId }: { channelId: string }) {
  const workflows = useWorkflows((s) => s.workflows);
  const [open, setOpen] = useState<Workflow | null>(null);
  const forms = workflows.filter(
    (w) =>
      w.enabled &&
      w.channelId === channelId &&
      w.definition.trigger.type === "form.submitted",
  );
  if (forms.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 mb-2">
      {forms.map((w) => (
        <button
          key={w.id}
          type="button"
          onClick={() => setOpen(w)}
          className="b-btn b-btn-secondary"
        >
          <FaIcon name="bolt" className="w-3.5 h-3.5" />
          {String(w.definition.trigger.config.button)}
        </button>
      ))}
      {open && <FormDialog workflow={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function FormDialog({
  workflow,
  onClose,
}: {
  workflow: Workflow;
  onClose: () => void;
}) {
  const { config } = workflow.definition.trigger;
  const fields = config.fields as ListField[];
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const submit = async () => {
    setSending(true);
    setError("");
    try {
      await workflowApi.submitForm(workflow.id, values);
      toast.success("Sent");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSending(false);
    }
  };

  return (
    <HqDialog
      title={String(config.button)}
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
            onClick={() => void submit()}
            disabled={sending}
            className="b-btn b-btn-bolster"
          >
            Submit
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {fields.map((field) => (
          <FieldInput
            key={field.key}
            field={field}
            value={values[field.key] ?? ""}
            onChange={(v) => setValues((s) => ({ ...s, [field.key]: v }))}
          />
        ))}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
