import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../sim';
import { nextTask, type TaskRecord } from './tasks';

const done = (n: number): Record<string, TaskRecord> => Object.fromEntries(SCENARIOS.slice(0, n).map(s => [s.id, { cleared: true, best: null }]));

describe('上に出す課題', () => {
  it('まだ達成していない最初の課題。挑戦中ならその課題、全部達成したらなし', () => {
    expect(nextTask({}, null)?.id).toBe(SCENARIOS[0].id);
    expect(nextTask(done(3), null)?.id).toBe(SCENARIOS[3].id);
    expect(nextTask(done(3), SCENARIOS[1].id)?.id).toBe(SCENARIOS[1].id);
    expect(nextTask(done(SCENARIOS.length), null)).toBeUndefined();
  });
});
