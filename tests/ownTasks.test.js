/**
 * Own daily tasks of the top levels (js/ownTasks.js), pure part.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canChooseOwnTasks, ownTaskChoices, toMyDayTask } from '../js/ownTasks.js';
import { myDayTexts } from '../js/studentHome.js';
import { taskLink } from '../js/todoForm.js';

const CATS = [
  { id: 'c1', name: '2d2r', section: 'basics', active: true },
  { id: 'c2', name: '3d3r', section: 'basics', active: true },
];

describe('own tasks', () => {
  it('only Graduate, Master and Grandmaster students choose', () => {
    for (const level of ['Graduate', 'Master', 'Grandmaster']) assert.equal(canChooseOwnTasks({ role: 'student', level }), true, level);
    assert.equal(canChooseOwnTasks({ role: 'student', level: 'Level 6' }), false);
    assert.equal(canChooseOwnTasks({ role: 'teacher', level: 'Master' }), false);
    assert.equal(canChooseOwnTasks(null), false);
  });

  it('a task links to its practice without a task ID', () => {
    const row = toMyDayTask({ id: 'x', section: 'basics', category_id: 'c1', required_count: 2, done_count: 1, done: false }, CATS);
    assert.match(row.task_title, /2d2r/);
    assert.equal(row.task_id, undefined);
    assert.doesNotMatch(taskLink(row, CATS), /todo_task_id|task_id=/);
  });

  it('My Day counts own tasks and never says 0 of 0', () => {
    const done = { done: true };
    const open = { done: false };
    const onlyOwn = myDayTexts([], [done]);
    assert.equal(onlyOwn.count, '1 of 1 tasks done today');
    assert.equal(onlyOwn.ownCounts, true, 'any practice counts on a day without set tasks');
    assert.match(onlyOwn.rule, /any practice counts/);

    const both = myDayTexts([done, open], [done]);
    assert.equal(both.count, '2 of 3 tasks done today');
    assert.equal(both.ownCounts, false);
    assert.match(both.rule, /your teacher's tasks are done \(1 of 2 done\)/);

    assert.equal(myDayTexts([], []).count, 'No tasks today');
    assert.match(myDayTexts([open], []).rule, /all of today's tasks are done \(0 of 1 done\)/);
  });

  it('offers only what the student may practise', () => {
    const sections = (access, opts) => ownTaskChoices(CATS, access, opts).map((c) => c.section);
    assert.ok(sections(null).includes('basics'));
    assert.ok(!sections(null, { memoriad: false }).includes('memoriad'));
    assert.ok(!sections({ main_round: { eligible: false } }).includes('round'));
  });
});
