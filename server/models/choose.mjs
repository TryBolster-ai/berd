/* Newest first. Google gives no dates, so its versions decide. */
const newestFirst = (a, b) =>
  (b.releasedAt ?? "").localeCompare(a.releasedAt ?? "") ||
  b.id.localeCompare(a.id, "en", { numeric: true });

/* A person may pick a preview or retiring model. HQ picks one only when nothing
   else is left. */
const newest = (models) => {
  const sorted = [...models].sort(newestFirst);
  return (
    sorted.find((m) => !m.preview && !m.retiring) ??
    sorted.find((m) => !m.preview) ??
    sorted[0]
  );
};

/**
 * Which model to use for a provider.
 *
 * `picked` is the model a person chose, or null to let HQ choose. HQ stays on its
 * standard model while that is offered, so a new release never changes cost or
 * behaviour by itself. When a model is gone, the newest of the same family takes
 * over, and only then the newest of all.
 *
 * With no list yet there is nothing to check against, so the choice is trusted.
 */
export function chooseModel({ standard, models, picked }) {
  const find = (id) => models.find((m) => m.id === id);
  if (models.length === 0) return { model: picked ?? standard, missing: false };
  if (picked && find(picked.id))
    return { model: find(picked.id), missing: false };

  const relatives = (family) =>
    models.filter((m) => m.family === family && !m.preview && !m.retiring);
  const listed = find(standard.id);
  const model =
    newest(picked ? relatives(picked.family) : []) ??
    (listed && !listed.retiring ? listed : undefined) ??
    newest(relatives(standard.family)) ??
    newest(models);
  return { model, missing: Boolean(picked) };
}
