import type { ViewerPlugins } from "@embedpdf/viewer-react";

/* The viewer's own types of what its parts give back. It does not name them. */

export type FormField = ReturnType<ViewerPlugins["form"]["list"]>[number];
/** Text, true or false, a list of choices, or null for nothing. */
export type FieldValue = ReturnType<
  ViewerPlugins["form"]["exportValues"]
>[string];
export type SearchHit = Awaited<
  ReturnType<ViewerPlugins["search"]["findAll"]>
>[number];
/** Names a page for as long as it is in the PDF, wherever it is moved to. */
export type PageRef = SearchHit["page"];
