import assert from "node:assert/strict";
import { test } from "node:test";
import { splitStatements } from "../shared/databases/statements.mjs";

const texts = (engine, script) =>
  splitStatements(engine, script).map((s) => s.text);

test("a semicolon ends a statement, unless it is in quotes or in a comment", () => {
  const script = [
    "USE shop;",
    "",
    "-- First; the note",
    "/* and; another */ SELECT 'a;b', \"c;d\", `e;f` ; # last; one",
    "INSERT INTO t VALUES ('it''s; ok', 'it\\'s; ok');",
    "SELECT 5--3;",
    "PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;",
    "  ;;",
    "SELECT 1",
  ].join("\n");
  const found = splitStatements("mysql", script);
  assert.deepEqual(
    found.map((s) => [s.line, s.text]),
    [
      [1, "USE shop"],
      [4, "SELECT 'a;b', \"c;d\", `e;f`"],
      [5, "INSERT INTO t VALUES ('it''s; ok', 'it\\'s; ok')"],
      [6, "SELECT 5--3"],
      [7, "PREPARE s FROM @sql"],
      [7, "EXECUTE s"],
      [7, "DEALLOCATE PREPARE s"],
      [9, "SELECT 1"],
    ],
  );
  for (const s of found) assert.equal(script.slice(s.from, s.to), s.text);
});

test("what MySQL reads inside a comment is a statement", () => {
  assert.deepEqual(
    texts("mysql", "/*!40101 SET NAMES utf8 */;\n/* not; this */\nSELECT 1;"),
    ["/*!40101 SET NAMES utf8 */", "SELECT 1"],
  );
});

test("a routine is one statement, with a DELIMITER and without", () => {
  const body = [
    "CREATE DEFINER=`a`@`b` PROCEDURE tidy(n INT)",
    "BEGIN",
    "  IF n > 1 THEN SELECT IF(n > 2, 'x', 'y'); END IF;",
    "  CASE n WHEN 1 THEN SELECT 1; END CASE;",
    "  SELECT CASE WHEN n THEN 1 ELSE 2 END;",
    "  BEGIN SELECT 3; END;",
    "END",
  ].join("\n");
  assert.deepEqual(texts("mysql", `${body};\nSELECT 1;`), [body, "SELECT 1"]);
  assert.deepEqual(
    texts("mysql", `DELIMITER $$\n${body}$$\nDELIMITER ;\nSELECT 1;`),
    [body, "SELECT 1"],
  );
  assert.deepEqual(
    texts(
      "sqlite",
      "CREATE TRIGGER t AFTER INSERT ON a BEGIN DELETE FROM b; END; SELECT [x;y] FROM a;",
    ),
    [
      "CREATE TRIGGER t AFTER INSERT ON a BEGIN DELETE FROM b; END",
      "SELECT [x;y] FROM a",
    ],
  );
  // BEGIN alone starts a transaction, and a table can have any name.
  assert.deepEqual(texts("mysql", "BEGIN; SELECT 1; COMMIT;").length, 3);
  assert.deepEqual(
    texts("mysql", "CREATE TABLE event (begin INT); SELECT 1;").length,
    2,
  );
});

test("Postgres has texts between dollars, comments in comments, and E'' texts", () => {
  const fn =
    "CREATE FUNCTION f() RETURNS int AS $body$ BEGIN RETURN 1; END; $body$ LANGUAGE plpgsql";
  assert.deepEqual(
    texts(
      "postgres",
      `${fn};\n/* a /* b; */ c; */ SELECT E'it\\'s; ok', 'a\\'; SELECT $1, $$x;y$$;`,
    ),
    [fn, "SELECT E'it\\'s; ok', 'a\\'", "SELECT $1, $$x;y$$"],
  );
});

test("the other kinds have commands and not statements", () => {
  assert.deepEqual(texts("redis", "# note\nGET a;b\r\n\n  DBSIZE"), [
    "GET a;b",
    "DBSIZE",
  ]);
  assert.deepEqual(
    splitStatements("redis", "# note\nGET a\n\n  DBSIZE").map((s) => s.line),
    [2, 4],
  );
  assert.deepEqual(texts("dynamodb", '\n{ "action":\n "scan" }\n'), [
    '{ "action":\n "scan" }',
  ]);
});

test("a script that never closes its quote, or has nothing in it, still ends", () => {
  assert.deepEqual(texts("mysql", "SELECT 'a; SELECT 1;"), [
    "SELECT 'a; SELECT 1;",
  ]);
  for (const nothing of ["", "  \n", "-- note", "/* open", "DELIMITER //"])
    assert.deepEqual(texts("mysql", nothing), []);
});
