/**
 * Trendz Tracker - practice history for the Progress page (js/practiceHistory.js)
 *
 * Loads the signed-in student's own website rounds since a day, with only the columns the
 * page needs. The database returns at most 1,000 rows a request, so it reads page by page.
 */

import { getSupabase, DemoDB } from './supabaseClient.js';
import { listSimpleResults } from './simplePracticeData.js';

const PAGE = 1000;
/** Stops a runaway loop. The busiest student has about 1,000 rounds in half a year. */
const MAX_PAGES = 10;

/** Reads every page of a query. Throws when a page fails, so a gap is never shown as "no practice". */
export async function readAllPages(makeQuery) {
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await makeQuery().range(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw new Error(error.message || 'Practice results did not load');
    rows.push(...(data || []));
    if ((data || []).length < PAGE) break;
  }
  return rows;
}

/** @param {string} from first day, YYYY-MM-DD in India time */
export async function fetchPracticeHistory(studentId, from) {
  const supabase = await getSupabase();
  if (!supabase) {
    // Demo rows are made up and carry no proof of website practice, so mark them.
    const onSite = (rows) => rows.map((r) => ({ ...r, source: 'site' }));
    return {
      results: onSite(DemoDB.getResultsWithTarget(studentId, null)),
      activityResults: onSite(DemoDB.getActivityResults(studentId)),
      simpleResults: await listSimpleResults(studentId, { isDemo: true }),
    };
  }
  const since = `${from}T00:00:00+05:30`;
  const own = (table, columns) => supabase.from(table).select(columns).eq('student_id', studentId)
    .order('created_at', { ascending: false }).order('id');
  const [results, activityResults, simpleResults] = await Promise.all([
    readAllPages(() => own('results', 'id, category_id, correct, total, time_seconds, entry_date, created_at, source').eq('source', 'site').gte('entry_date', from)),
    readAllPages(() => own('activity_results', 'id, activity_type, activity_name, correct, total, time_seconds, settings, created_at').gte('created_at', since)),
    readAllPages(() => own('simple_practice_results', 'id, activity_key, source, correct, total, time_seconds, practiced_on, created_at').eq('source', 'online').gte('practiced_on', from)),
  ]);
  return { results, activityResults, simpleResults };
}
