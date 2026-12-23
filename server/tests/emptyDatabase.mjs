import pg from "pg";

const HERE = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Makes the Postgres database that tests share as empty as a new one, like the SQLite
 * file that each of them gets for itself. People, admins and repositories of an earlier
 * test used to be there still, so some tests passed only in a database that was new.
 *
 * Everything in it goes, so it does this only on this computer.
 *
 * @param databaseUrl from HQ_TEST_DATABASE_URL. Without one the tests run on SQLite
 */
export async function emptyDatabase(databaseUrl) {
  if (!databaseUrl) return;
  const { hostname } = new URL(databaseUrl);
  if (!HERE.includes(hostname))
    throw new Error(
      `Tests delete everything in their database, and ${hostname} is not this computer`,
    );
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  } finally {
    await client.end();
  }
}
