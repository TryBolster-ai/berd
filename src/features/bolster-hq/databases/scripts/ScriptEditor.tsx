import { MySQL, PostgreSQL, SQLite, sql } from "@codemirror/lang-sql";
import { Compartment, Prec } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { keymap, placeholder } from "@codemirror/view";
import { basicSetup, EditorView } from "codemirror";
import { useEffect, useRef } from "react";
import type { DbEngine, DbTableInfo } from "../types";
import {
  activePlace,
  lineProgress,
  type Progress,
  showProgress,
} from "./lineProgress";

const DIALECTS = { mysql: MySQL, postgres: PostgreSQL, sqlite: SQLite };

const BEGINNINGS: Record<DbEngine, string> = {
  mysql: "SELECT * FROM users LIMIT 50;",
  postgres: "SELECT * FROM users LIMIT 50;",
  sqlite: "SELECT * FROM users LIMIT 50;",
  redis: "INFO keyspace\nDBSIZE",
  dynamodb: '{ "action": "scan", "table": "my_table", "limit": 25 }',
};

/** Knows the words of this kind of SQL and the tables of this database. Redis and DynamoDB
    have no SQL, and get a plain page. */
function languageOf(engine: DbEngine, tables: readonly DbTableInfo[]) {
  if (engine === "redis" || engine === "dynamodb") return [];
  return sql({
    dialect: DIALECTS[engine],
    schema: Object.fromEntries(tables.map((t) => [t.name, []])),
  });
}

const fills = EditorView.theme({
  "&": { height: "100%", fontSize: "13px" },
  ".cm-scroller": { overflow: "auto" },
});

/** Keeps the statement that runs on the screen, for who was already looking at it. Whoever
    scrolled away to read something else is left alone. */
function follow(view: EditorView, before: number | null) {
  const at = activePlace(view);
  if (at === null || at === before) return at;
  if (before !== null) {
    const { top } = view.lineBlockAt(Math.min(before, view.state.doc.length));
    const { scrollTop, clientHeight } = view.scrollDOM;
    if (top < scrollTop - 40 || top > scrollTop + clientHeight + 40) return at;
  }
  view.dispatch({
    effects: EditorView.scrollIntoView(at, { y: "nearest", yMargin: 48 }),
  });
  return at;
}

/** Where a script is written, and how its run goes, line by line. */
export function ScriptEditor({
  engine,
  tables,
  text,
  progress,
  onChange,
  onRun,
}: {
  engine: DbEngine;
  tables: readonly DbTableInfo[];
  text: string;
  progress: Progress | null;
  onChange: (text: string) => void;
  onRun: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const language = useRef(new Compartment());
  const lastPlace = useRef<number | null>(null);
  const now = useRef({ onChange, onRun });
  now.current = { onChange, onRun };

  // biome-ignore lint/correctness/useExhaustiveDependencies: one editor for as long as the script is open, and what changes reaches it below
  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      doc: text,
      extensions: [
        // Without this it would make an empty line.
        Prec.highest(
          keymap.of([
            {
              key: "Mod-Enter",
              run: () => {
                now.current.onRun();
                return true;
              },
            },
          ]),
        ),
        basicSetup,
        oneDark,
        fills,
        lineProgress,
        placeholder(BEGINNINGS[engine]),
        language.current.of(languageOf(engine, tables)),
        EditorView.contentAttributes.of({ "aria-label": "Script" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged)
            now.current.onChange(update.state.doc.toString());
        }),
      ],
      parent: host.current,
    });
    editor.current = view;
    view.focus();
    return () => {
      view.destroy();
      editor.current = null;
    };
  }, []);

  // The names of the tables come after the page.
  useEffect(() => {
    editor.current?.dispatch({
      effects: language.current.reconfigure(languageOf(engine, tables)),
    });
  }, [engine, tables]);

  // It was changed on another computer.
  useEffect(() => {
    const view = editor.current;
    if (!view || view.state.doc.toString() === text) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
    });
  }, [text]);

  useEffect(() => {
    const view = editor.current;
    if (!view) return;
    view.dispatch({ effects: showProgress.of(progress) });
    lastPlace.current = follow(view, lastPlace.current);
  }, [progress]);

  return <div ref={host} className="h-full" />;
}
