/**
 * The tickbox menu of Daily To-Dos (js/audiencePicker.js), pure part.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NO_LEVEL, audienceOfTask, audienceText, groupByLevel, isEmptyAudience, tickLevel, tickStudent,
} from '../js/audiencePicker.js';

const STUDENTS = [
  { id: 'a', full_name: 'Asha', level: 'Level 1' },
  { id: 'b', full_name: 'Bala', level: 'Level 1' },
  { id: 'c', full_name: 'Chetan', level: 'Master' },
  { id: 'd', full_name: 'Divya', level: null },
];
const NONE = { levels: [], studentIds: [] };

describe('audience picker', () => {
  it('groups students in level order, and lists empty levels for owners', () => {
    assert.deepEqual(groupByLevel(STUDENTS).map((g) => [g.level, g.students.length]), [['Level 1', 2], ['Master', 1], [NO_LEVEL, 1]]);
    const all = groupByLevel(STUDENTS, { allLevels: true }).map((g) => g.level);
    assert.equal(all.length, 13);
    assert.ok(all.includes('Grandmaster'));
  });

  it('an owner ticks a whole level; a teacher ticks its students', () => {
    assert.deepEqual(tickLevel(NONE, 'Level 1', true, STUDENTS), { levels: ['Level 1'], studentIds: [] });
    assert.deepEqual(tickLevel(NONE, 'Level 1', true, STUDENTS, { wholeLevels: false }), { levels: [], studentIds: ['a', 'b'] });
    assert.deepEqual(tickLevel(NONE, NO_LEVEL, true, STUDENTS), { levels: [], studentIds: ['d'] }, 'no level cannot be saved as a level');
  });

  it('ticking a level absorbs its named students, unticking clears them', () => {
    const some = { levels: [], studentIds: ['a', 'c'] };
    assert.deepEqual(tickLevel(some, 'Level 1', true, STUDENTS), { levels: ['Level 1'], studentIds: ['c'] });
    assert.deepEqual(tickLevel(some, 'Level 1', false, STUDENTS), { levels: [], studentIds: ['c'] });
  });

  it('unticking one student of a ticked level keeps the others by name', () => {
    const state = { levels: ['Level 1', 'Master'], studentIds: [] };
    assert.deepEqual(tickStudent(state, 'a', false, STUDENTS), { levels: ['Master'], studentIds: ['b'] });
    assert.deepEqual(tickStudent(NONE, 'c', true, STUDENTS), { levels: [], studentIds: ['c'] });
  });

  it('says who gets a task', () => {
    assert.equal(audienceText({ levels: ['Master', 'Level 3'], studentIds: ['a', 'b'] }), 'Level 3, Master and 2 students');
    assert.equal(audienceText({ studentIds: ['a'] }), '1 student');
    assert.ok(isEmptyAudience(NONE));
  });

  it('reads old and new saved tasks', () => {
    assert.deepEqual(audienceOfTask({ target_scope: 'all', level: null }), { all: true, levels: [], studentIds: [] });
    assert.deepEqual(audienceOfTask({ target_scope: 'all', level: 'Level 2' }), { all: false, levels: ['Level 2'], studentIds: [] });
    assert.deepEqual(
      audienceOfTask({ target_scope: 'targeted', levels: ['Master'], daily_task_recipients: [{ student_id: 'a' }] }),
      { all: false, levels: ['Master'], studentIds: ['a'] },
    );
  });
});
