import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import { Muted, useAction } from "../parts";
import type { ProductDetail } from "../types";
import { productApi } from "../useProducts";

/** What the product manager reads before every plan, so that a mistake is made once.
    Anyone can add what it should know. Taking away what is no longer true is for people
    who may decide. */
export function Lessons({ detail }: { detail: ProductDetail }) {
  const { product, lessons } = detail;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const { busy, error, run } = useAction();
  const add = async () => {
    if (!text.trim()) return;
    if (await run(() => productApi.addLesson(product.id, text.trim())))
      setText("");
  };
  return (
    <section className="b-card p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
        <div className="w-40">
          <h2 className="b-h text-base">What it has learned</h2>
          <Muted className="block mt-0.5">Read before every plan</Muted>
        </div>
        {lessons.length ? (
          <ul className="flex-1 basis-64 min-w-0 grid gap-x-6 gap-y-4 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]">
            {lessons.map((lesson) => (
              <li key={lesson.id} className="flex items-start gap-2 min-w-0">
                <div className="flex-1 min-w-0 text-sm break-words">
                  {lesson.text}
                  {lesson.learnedFrom && (
                    <Muted className="block mt-0.5">{lesson.learnedFrom}</Muted>
                  )}
                </div>
                {editing && product.mayDecide && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run(() => productApi.removeLesson(product.id, lesson.id))
                    }
                    aria-label={`Remove “${lesson.text}”`}
                    title="Remove"
                    className="p-1 rounded-(--b-radius-control) b-hover-btn"
                    style={{ color: "var(--b-pitch-600)" }}
                  >
                    <FaIcon name="x" className="w-3 h-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p
            className="flex-1 basis-64 text-sm"
            style={{ color: "var(--b-pitch-600)" }}
          >
            Nothing yet. Press Edit to tell it something it should never forget.
          </p>
        )}
        <button
          type="button"
          onClick={() => setEditing(!editing)}
          aria-expanded={editing}
          className="b-btn b-btn-secondary"
        >
          {!editing && <FaIcon name="pencil" className="w-3 h-3" />}
          {editing ? "Done" : "Edit"}
        </button>
      </div>
      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
          className="flex gap-2"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            aria-label="Something it should know"
            placeholder="Something it should know"
            className="b-input flex-1 min-w-0 px-3 py-1.5 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !text.trim()}
            className="b-btn b-btn-secondary"
          >
            Add
          </button>
        </form>
      )}
      <ErrorText>{error}</ErrorText>
    </section>
  );
}
