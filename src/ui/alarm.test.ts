import { describe, expect, it } from 'vitest';
import { createFacility, startOutage, stopPump } from '../sim';
import { alarmed, alarmHtml, alarmMsg, alarms } from './alarm';

describe('警報', () => {
  it('何も起きていなければ空、停電とポンプの停止は出して、止まったポンプにだけ直すボタン', () => {
    const fs = createFacility(true), pumps: [string, string][] = [['rack1', '棚1'], ['rack2', '棚2']];
    expect(alarms(fs, pumps)).toEqual([]);
    expect(alarmHtml(alarms(fs, pumps))).toBe('');
    startOutage(fs, 3);
    stopPump(fs, 'rack2');
    const list = alarms(fs, pumps, { ups: true }), html = alarmHtml(list);
    expect(list.map(a => a.key)).toEqual(['outage', 'pump:rack2']);
    expect(html).toContain('停電中');
    expect(html).toContain('data-fix="rack2"');
    expect(html).not.toContain('data-fix="rack1"');
    // 説明は札ではなく制御盤の吹き出しに
    expect(html).not.toContain('非常用電源');
    const msg = alarmMsg(list, { onFix: () => {} });
    expect(msg.pages.join()).toContain('非常用電源');
    expect(msg.actions).toContain('data-fix="rack2"');
    expect(msg.actions).not.toContain('data-fix="rack1"');
    expect(msg.pause).toBe('slow');
  });

  it('記録の新しい分に停電・ポンプの停止があれば警報', () => {
    const log = [{ kind: 'pumpStop' }, { kind: 'morning' }];
    expect(alarmed(log, 0)).toBe(true);
    expect(alarmed(log, 1)).toBe(false);
  });
});
