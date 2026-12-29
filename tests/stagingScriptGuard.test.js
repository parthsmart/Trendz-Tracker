/**
 * The staging-only SQL scripts must refuse any database that is not staging.
 * Proof of staging is the test account stg-adm@trendz.local in auth.users,
 * so no real student's name or ID is needed.
 * Run with: node --test tests/stagingScriptGuard.test.js
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'supabase');
const LATCH = "SET app.target_environment = 'staging_xhgzbbkvwojwfbexvcmh';";
const guarded = fs.readdirSync(DIR)
  .filter((name) => /^staging_.*\.sql$/.test(name))
  .map((name) => ({ name, sql: fs.readFileSync(path.join(DIR, name), 'utf8') }))
  .filter(({ sql }) => sql.includes("current_setting('app.target_environment', true)"));

// The safety block is the first DO block of each script.
const guardBlock = (sql) => sql.match(/DO \$\$[\s\S]*?END \$\$;/)[0];

describe('staging script guard', () => {
  it('covers every script with the staging latch', () => {
    assert.equal(guarded.length, 11);
  });

  it('refuses a live-like database, and changes nothing', async () => {
    const db = await PGlite.create();
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id INT, email TEXT);
      INSERT INTO auth.users VALUES (1, 'bar_01@example.test');
      CREATE TABLE public.profiles (id INT, student_code TEXT, full_name TEXT);
      INSERT INTO public.profiles VALUES (1, 'BAR_01', 'Sample Student');
    `);
    const objects = async () => (await db.query(`
      SELECT (SELECT count(*)::int FROM pg_class) AS tables, (SELECT count(*)::int FROM pg_proc) AS functions
    `)).rows[0];
    const before = await objects();
    for (const { name, sql } of guarded) {
      await assert.rejects(db.exec(`${LATCH}\n${sql}`), /NOT A STAGING DATABASE: test account/, name);
      await db.exec('ROLLBACK;');
      assert.deepEqual(await objects(), before, name);
    }
    await db.close();
  });

  it('refuses a database without auth.users', async () => {
    const db = await PGlite.create();
    for (const { name, sql } of guarded) {
      await assert.rejects(db.exec(`${LATCH}\n${guardBlock(sql)}`), /NOT A STAGING DATABASE: auth\.users/, name);
    }
    await db.close();
  });

  it('lets a database with the staging test account through', async () => {
    const db = await PGlite.create();
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id INT, email TEXT);
      INSERT INTO auth.users VALUES (1, 'stg-adm@trendz.local');
    `);
    for (const { name, sql } of guarded) {
      // Some guard blocks also check tables later on; only the staging proof matters here.
      try {
        await db.exec(`${LATCH}\n${guardBlock(sql)}`);
      } catch (err) {
        assert.doesNotMatch(err.message, /NOT A STAGING DATABASE|OPERATOR|SAFETY/, name);
      }
    }
    await db.close();
  });
});
