import { useId, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../../workflows/fields";
import { useAction } from "../parts";
import { productApi, useProducts } from "../useProducts";

export function ReportBugButton({ productId }: { productId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="b-btn b-btn-secondary"
      >
        <FaIcon name="plus" className="w-3.5 h-3.5" />
        Report a bug
      </button>
      {open && (
        <ReportBugDialog productId={productId} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/** Anyone may report one, about any product. Without a product, HQ sorts it by its words,
    or leaves it for a person under All products. */
export function ReportBugDialog({
  productId,
  onClose,
}: {
  productId: string | null;
  onClose: () => void;
}) {
  const products = useProducts((s) => s.home?.products) ?? [];
  const [bug, setBug] = useState({
    title: "",
    body: "",
    page: "",
    company: "",
    stopsWork: false,
    productId: productId ?? "",
  });
  const { busy, error, run } = useAction();
  const formId = useId();
  const typed =
    (key: "title" | "body" | "page" | "company" | "productId") =>
    (e: { target: { value: string } }) =>
      setBug({ ...bug, [key]: e.target.value });

  const send = () =>
    run(async () => {
      const company = bug.company.trim();
      await productApi.reportBug({
        title: bug.title.trim(),
        body: bug.body.trim(),
        page: bug.page.trim(),
        companies: company ? [company] : [],
        stopsWork: bug.stopsWork,
        productId: bug.productId || null,
      });
      onClose();
    });

  return (
    <HqDialog
      title="Report a bug"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            disabled={busy || !bug.title.trim()}
            className="b-btn b-btn-bolster"
          >
            Report it
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="space-y-4"
      >
        <Labelled label="What is wrong, in one line">
          <input
            value={bug.title}
            onChange={typed("title")}
            maxLength={200}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled
          label="What happened"
          optional
          help="What was done, what came of it, and what should have."
        >
          <textarea
            rows={4}
            value={bug.body}
            onChange={typed("body")}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled
          label="Where"
          optional
          help="The screen, or the address of the page."
        >
          <input
            value={bug.page}
            onChange={typed("page")}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled
          label="Company"
          optional
          help="Who it happened to. Bugs that hit more companies are fixed sooner."
        >
          <input
            value={bug.company}
            onChange={typed("company")}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled label="Product">
          <select
            value={bug.productId}
            onChange={typed("productId")}
            className={INPUT_CLASS}
          >
            <option value="">Not sure</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Labelled>
        <label
          className="flex items-center gap-2 text-sm"
          style={{ color: "var(--b-pitch)" }}
        >
          <input
            type="checkbox"
            checked={bug.stopsWork}
            onChange={(e) => setBug({ ...bug, stopsWork: e.target.checked })}
            style={{ accentColor: "var(--b-check)" }}
          />
          It stops people working
        </label>
        <ErrorText>{error}</ErrorText>
      </form>
    </HqDialog>
  );
}
