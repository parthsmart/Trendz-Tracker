/** Feature switches: beta for picked students and centres, and the switches added in migration 82. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

import { NO_BETA_KEYS, featureForPath, isAssignedLink, isPreviewFor, isVisibleFor, normalizeFlags } from '../shared/featureFlags.js';
import { featureCss } from '../js/featureFlags.js';
import { listHtml } from '../js/featureSwitches.js';
import { cleanTerm, picksText } from '../js/betaPicker.js';
import { handleLiveClassRequest } from '../api/_liveClass.js';

const read = (p) => fs.readFileSync(new URL(`../supabase/${p}`, import.meta.url), 'utf8');
const id = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [OWNER, DIRECTOR, TEACHER_A, TEACHER_B, HEAD_A, SAM_A, SUE_A, BEN_B, GONE_A] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id);
const [CENTRE_A, CENTRE_B] = [id('a'), id('b')];

let db;
async function as(uid, sql, params) {
  await db.exec(`SET app.uid = '${uid}'; SET ROLE authenticated;`);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec(`RESET ROLE; SET app.uid = '';`);
  }
}
const allowed = async (uid, key) => (await as(uid, 'SELECT public.feature_allowed($1) a', [key]))[0].a;
const allowedFor = async (uid, key) => (await db.query('SELECT public.feature_allowed_for($1, $2) a', [key, uid])).rows[0].a;
const seen = async (uid, key) => (await as(uid, 'SELECT state FROM public.feature_flags_list() WHERE key = $1', [key]))[0].state;
const setBeta = (key, students, centres, uid = OWNER) =>
  as(uid, 'SELECT public.feature_beta_set($1, $2::uuid[], $3::uuid[]) r', [key, students, centres]);

describe('beta in the database', () => {
  before(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.uid', true), '')::uuid $$;
      CREATE TABLE public.centres (id uuid PRIMARY KEY, name text, code text);
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text NOT NULL, full_name text, student_code text, level text,
        active boolean NOT NULL DEFAULT true, centre_id uuid REFERENCES public.centres (id));
      CREATE FUNCTION public.my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT role FROM public.profiles WHERE id = auth.uid() AND active $$;
      CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT COALESCE(public.my_role() IN ('owner', 'admin'), false) $$;
      CREATE TABLE public.homework_assignments (title text);
      GRANT ALL ON public.homework_assignments TO authenticated;
      INSERT INTO public.centres VALUES ('${CENTRE_A}', 'Alpha', 'ALP'), ('${CENTRE_B}', 'Beeta', 'BEE');
      INSERT INTO public.profiles VALUES
        ('${OWNER}', 'owner', 'Olive', NULL, NULL, true, NULL), ('${DIRECTOR}', 'director', 'Dee', NULL, NULL, true, NULL),
        ('${TEACHER_A}', 'teacher', 'Tara', NULL, NULL, true, '${CENTRE_A}'), ('${TEACHER_B}', 'teacher', 'Tom', NULL, NULL, true, '${CENTRE_B}'),
        ('${HEAD_A}', 'centre_head', 'Hari', NULL, NULL, true, '${CENTRE_A}'),
        ('${SAM_A}', 'student', 'Sam', 'ALP_01', 'Level 1', true, '${CENTRE_A}'), ('${SUE_A}', 'student', 'Sue', 'ALP_02', 'Level 2', true, '${CENTRE_A}'),
        ('${BEN_B}', 'student', 'Ben', 'BEE_01', 'Level 1', true, '${CENTRE_B}'), ('${GONE_A}', 'student', 'Gone', 'ALP_03', 'Level 1', false, '${CENTRE_A}');
    `);
    await db.exec(read('migrations/49_feature_flags.sql'));
    await db.exec(`INSERT INTO public.feature_flags (key, label, state) VALUES ('auto_pause_idle', 'Pause idle students', 'off')`);
    await db.exec(read('migrations/82_beta_switches.sql'));
  });
  after(() => db.close());

  it('runs twice, and new switches start on Everyone', async () => {
    await as(OWNER, `SELECT public.feature_flag_set('elements', 'off')`);
    await db.exec(read('migrations/82_beta_switches.sql'));
    assert.equal(await seen(OWNER, 'elements'), 'off', 'the owner\'s position is kept');
    for (const key of ['live_classes', 'homework', 'basics', 'leaderboard']) assert.equal(await seen(SAM_A, key), 'everyone', key);
  });

  it('a picked student gets it, with the staff of their centre and the owner; nobody else', async () => {
    await setBeta('live_classes', [SAM_A], []);
    for (const uid of [SAM_A, TEACHER_A, HEAD_A, OWNER]) {
      assert.equal(await allowed(uid, 'live_classes'), true, uid);
      assert.equal(await allowedFor(uid, 'live_classes'), true, uid);
    }
    for (const uid of [SUE_A, BEN_B, TEACHER_B, DIRECTOR]) {
      assert.equal(await allowed(uid, 'live_classes'), false, uid);
      assert.equal(await allowedFor(uid, 'live_classes'), false, uid);
    }
  });

  it('only the owner reads "beta"; others read everyone or off', async () => {
    assert.equal(await seen(OWNER, 'live_classes'), 'beta');
    assert.equal(await seen(SAM_A, 'live_classes'), 'everyone');
    assert.equal(await seen(SUE_A, 'live_classes'), 'off');
  });

  it('a picked centre means all its active people, also after someone moves', async () => {
    await setBeta('live_classes', [], [CENTRE_A]);
    for (const uid of [SAM_A, SUE_A, TEACHER_A]) assert.equal(await allowedFor(uid, 'live_classes'), true, uid);
    assert.equal(await allowedFor(BEN_B, 'live_classes'), false);
    assert.equal(await allowedFor(GONE_A, 'live_classes'), false, 'inactive');
    await db.exec(`UPDATE public.profiles SET centre_id = '${CENTRE_A}' WHERE id = '${BEN_B}'`);
    assert.equal(await allowedFor(BEN_B, 'live_classes'), true);
    await db.exec(`UPDATE public.profiles SET centre_id = '${CENTRE_B}' WHERE id = '${BEN_B}'`);
  });

  it('lists, replaces and audits the picks', async () => {
    await db.exec('DELETE FROM public.feature_flag_audit');
    await setBeta('live_classes', [BEN_B, BEN_B], [CENTRE_A]);
    await setBeta('live_classes', [BEN_B], [CENTRE_A]); // the same again: no new line
    assert.deepEqual(await as(OWNER, 'SELECT * FROM public.feature_beta_list()'), [
      { key: 'live_classes', kind: 'centre', id: CENTRE_A, name: 'Alpha', detail: 'ALP' },
      { key: 'live_classes', kind: 'student', id: BEN_B, name: 'Ben', detail: 'BEE_01 · Level 1' },
    ]);
    const { rows } = await db.query('SELECT before_state, after_state FROM public.feature_flag_audit');
    assert.deepEqual(rows, [{ before_state: 'beta', after_state: 'beta' }]);
  });

  it('keeps the picks while the switch is off, and needs picks to go to beta', async () => {
    await as(OWNER, `SELECT public.feature_flag_set('live_classes', 'off')`);
    assert.equal(await allowed(OWNER, 'live_classes'), false);
    await as(OWNER, `SELECT public.feature_flag_set('live_classes', 'beta')`);
    assert.equal(await allowed(BEN_B, 'live_classes'), true);
    await assert.rejects(as(OWNER, `SELECT public.feature_flag_set('memoriad', 'beta')`), /at least one/);
    await assert.rejects(setBeta('memoriad', [], []), /at least one/);
  });

  it('refuses bad picks, auto-pause, and anyone but the owner', async () => {
    await assert.rejects(setBeta('memoriad', [TEACHER_A], []), /students were not found/);
    await assert.rejects(setBeta('memoriad', [], [id('c')]), /centres were not found/);
    await assert.rejects(setBeta('nope', [SAM_A], []), /Unknown feature/);
    await assert.rejects(setBeta('auto_pause_idle', [SAM_A], []), /no beta/);
    assert.equal((await db.query(`SELECT count(*)::int n FROM public.feature_beta WHERE key = 'auto_pause_idle'`)).rows[0].n, 0);
    for (const uid of [SAM_A, TEACHER_A, DIRECTOR]) {
      await assert.rejects(setBeta('memoriad', [SAM_A], [], uid), /Only the owner/);
      await assert.rejects(as(uid, 'SELECT * FROM public.feature_beta_list()'), /Only the owner/);
    }
    await assert.rejects(as(SAM_A, 'SELECT * FROM public.feature_beta'), /permission denied/);
    await assert.rejects(as(SAM_A, `SELECT public.feature_in_beta('memoriad', '${SUE_A}')`), /permission denied/);
  });

  it('homework off or in beta stops others from setting homework', async () => {
    const add = (uid) => as(uid, `INSERT INTO public.homework_assignments VALUES ('x')`);
    await setBeta('homework', [], [CENTRE_A]);
    await add(TEACHER_A);
    await assert.rejects(add(TEACHER_B), /switched off/);
  });

  it('the rollback leaves nobody with more access', async () => {
    await db.exec(read('rollbacks/82_beta_switches_rollback.sql'));
    assert.equal((await db.query(`SELECT count(*)::int n FROM public.feature_flags WHERE key = 'live_classes'`)).rows[0].n, 0);
    assert.equal(await allowed(SAM_A, 'memoriad'), true);
    await assert.rejects(as(OWNER, `SELECT public.feature_flag_set('memoriad', 'beta')`), /State must be/);
  });
});

describe('the website', () => {
  const owner = { role: 'admin', network_role: 'owner' };
  const student = { role: 'student' };
  const teacher = { role: 'teacher' };

  it('live classes off closes the student, class room and staff pages, and hides every link', () => {
    for (const p of ['my-live-classes', 'live-room', 'live-classes']) assert.equal(featureForPath(`/pages/${p}.html`), 'live_classes', p);
    const flags = normalizeFlags({ live_classes: 'off' });
    for (const who of [owner, student, teacher]) assert.equal(isVisibleFor('live_classes', who, flags), false);
    const css = featureCss(teacher, flags);
    assert.match(css, /a\[href="\/pages\/live-classes\.html"\]/);
    assert.match(css, /a\[href\^="\/pages\/live-room\.html\?"\]/);
  });

  it('beta is tagged for the owner and closed for a browser that was not told otherwise', () => {
    const flags = normalizeFlags({ live_classes: 'beta' });
    assert.equal(isVisibleFor('live_classes', owner, flags), true);
    assert.equal(isPreviewFor('live_classes', owner, flags), true);
    assert.equal(isVisibleFor('live_classes', student, flags), false);
    assert.match(featureCss(owner, flags), /content:"Beta"/);
  });

  it('work a teacher has set still opens while its practice page is off', () => {
    assert.equal(isAssignedLink('flash_anzan', '?homework_id=1&digits=2'), true);
    assert.equal(isAssignedLink('basics', '?cat=1&todo_task_id=2'), true);
    assert.equal(isAssignedLink('flash_anzan', '?digits=2'), false);
    assert.equal(isAssignedLink('live_classes', '?student_id=1'), false);
    const css = featureCss(student, normalizeFlags({ basics: 'off' }));
    assert.match(css, /a\[href="\/pages\/basics\.html"\]/);
    assert.doesNotMatch(css, /basics\.html\?/);
  });

  it('the page offers Beta where it works and says who is in it', () => {
    const rows = [{ key: 'live_classes', label: 'Live classes', state: 'beta' }, { key: 'auto_pause_idle', label: 'Pause', state: 'off' }];
    const html = listHtml(rows, { live_classes: [{ kind: 'student', id: '1', name: '<Sam>' }] });
    assert.match(html, /For &lt;Sam&gt;, and you/);
    assert.equal(html.match(/value="beta"/g).length, 1);
    assert.deepEqual([...NO_BETA_KEYS], ['auto_pause_idle']);
    assert.doesNotMatch(listHtml([{ ...rows[0], state: 'off' }], null), /value="beta"/, 'no Beta before migration 82');
  });

  it('names and search text', () => {
    const p = (name) => ({ name });
    assert.equal(picksText([p('A')]), 'A');
    assert.equal(picksText([p('A'), p('B')]), 'A and B');
    assert.equal(picksText([p('A'), p('B'), p('C'), p('D')]), 'A, B, C and 1 more');
    assert.equal(cleanTerm('  a",role.eq.(x)%  राम '), 'a role eq x राम');
  });

  it('the live class API refuses a person whose switch is off', async () => {
    const res = { setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; } };
    const profile = { id: SAM_A, full_name: 'Sam', role: 'student', active: true };
    const query = { select: () => query, eq: () => query, single: async () => ({ data: profile, error: null }) };
    const supabase = {
      auth: { getUser: async () => ({ data: { user: { id: SAM_A } }, error: null }) },
      from: () => query,
      rpc: async (name, args) => {
        assert.deepEqual([name, args], ['feature_allowed_for', { p_key: 'live_classes', p_user: SAM_A }]);
        return { data: false, error: null };
      },
    };
    await handleLiveClassRequest({ method: 'POST', headers: { authorization: 'Bearer beta-test' }, body: { action: 'join', classId: 'x' } }, res, { supabase });
    assert.equal(res.code, 403);
    assert.equal(res.body.code, 'feature_off');
  });
});
