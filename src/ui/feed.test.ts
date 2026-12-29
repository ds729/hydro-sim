import { describe, expect, it } from 'vitest';
import { applyCommand, applyFarmCommand, createFarm, farmTick, setRules, startScenario, templateRules, tick, type FacilityState, type SimState } from '../sim';
import { alarmMsg, alarms } from './alarm';
import { BubbleQueue, type Msg } from './bubble';
import { logHtml } from './farmlog';
import { Feed, farmRoute, growRoute } from './feed';

/** 受け口の代わり：吹き出しと通知を貯める */
function sinks() {
  const bubbles: Msg[] = [], notices: { text: string; merge?: string }[] = [];
  return { bubbles, notices, bubble: (m: Msg) => bubbles.push(m), notice: (text: string, o?: { merge?: string }) => notices.push({ text, merge: o?.merge }) };
}

const msg = (key: string, prio: number): Msg => ({ key, prio, speaker: '', tone: 'memo', pages: [''] });

describe('吹き出しの順番（v1.2 区切り5）', () => {
  it('優先度の高い方から、同じなら先に来た方から出す。出し続ける物は同じ key なら順番を変えない', () => {
    const q = new BubbleQueue();
    q.push(msg('memo1', 10));
    q.push(msg('memo2', 10));
    expect(q.current()?.key).toBe('memo1');
    q.set('alarm', msg('alarm:a', 30));
    expect(q.current()?.key).toBe('alarm:a');
    expect(q.waiting()).toBe(2);
    q.close('alarm:a');
    expect(q.has('alarm')).toBe(false);
    q.close('memo1');
    expect(q.current()?.key).toBe('memo2');
  });

  it('同じ key は新しい方に替え、上限を超えたら優先度の低い古い物から捨てる', () => {
    const q = new BubbleQueue(3);
    q.push(msg('a', 10));
    q.push(msg('r', 40));
    q.push(msg('a', 10));
    expect(q.waiting()).toBe(1);
    q.push(msg('b', 10));
    q.push(msg('c', 10));
    expect(q.current()?.key).toBe('r');
    q.close('r');
    // a・b・c のうち a が捨てられている
    expect(q.current()?.key).toBe('b');
  });
});

describe('観察メモをまとめる・警報のボタン（v1.4）', () => {
  const memo = (key: string, pause?: 'stop'): Msg => ({ ...msg(key, 10), log: '記録', ...(pause ? { pause } : { ttl: 15 }) });

  it('続けて来た観察メモは1つにまとめて残りを数え、1回で閉じる。ほかの物はまとめない', () => {
    const q = new BubbleQueue();
    for (const k of ['a', 'b', 'c', 'b']) q.push(memo(k));
    q.push(msg('offer', 15));
    expect(q.current()?.key).toBe('offer');
    expect(q.rest()).toBe(0);
    q.close('offer');
    expect([q.current()?.key, q.rest(), q.waiting()]).toEqual(['a', 2, 0]);
    q.close('a');
    expect(q.current()).toBeNull();
  });

  it('時間を止める物（初めての症状）が後から来たら、そちらを出す', () => {
    const q = new BubbleQueue();
    q.push(memo('a'));
    q.push(memo('b', 'stop'));
    q.push(memo('c', 'stop'));
    expect([q.current()?.key, q.current()?.pause, q.rest()]).toEqual(['b', 'stop', 2]);
  });

  it('警報：止まったポンプが1つなら「直す」で閉じ、2つ以上なら開いたまま続けて直せる。停電だけなら「わかった」', () => {
    const press = { dataset: { fix: 'r1' } } as unknown as HTMLButtonElement, fixed: string[] = [];
    const make = (outage: number, down: string[]) => alarmMsg(alarms({ outage, pumpDown: down } as unknown as FacilityState, [['r1', '棚1'], ['r2', '棚2']]), { onFix: id => fixed.push(id) });
    const one = make(3, ['r1']), two = make(0, ['r1', 'r2']);
    expect(one.closable).toBe(false);
    expect(one.actions!.match(/<button/g)).toHaveLength(2);
    expect(one.on!(press)).toBe(false);
    expect(two.actions).toContain('棚2を直す');
    expect(two.on!(press)).toBe(true);
    expect(fixed).toEqual(['r1', 'r1']);
    expect(make(3, []).closable).toBe(true);
  });
});

describe('記録の振り分け（v1.2 区切り5）', () => {
  it('観察メモは吹き出し、操作・復旧は通知、朝の記録は日誌だけ、停電・ポンプの停止は警報に任せて出さない', () => {
    expect(growRoute({ hour: 0, kind: 'morning', ec: 1, ph: 6, water: 2, growth: 0 })).toBeNull();
    expect(growRoute({ hour: 0, kind: 'outage', hours: 3 })).toBeNull();
    expect(growRoute({ hour: 0, kind: 'pumpStop', target: 'bed' })).toBeNull();
    expect(farmRoute({ hour: 0, kind: 'delivery', contract: 'c', grams: 100, short: 0, yen: 500 })).toBe('notice');
    expect(farmRoute({ hour: 0, kind: 'delivery', contract: 'c', grams: 0, short: 100, yen: 0, cause: 'notSown' })).toBe('memo');
    expect(farmRoute({ hour: 0, kind: 'offer', offer: 'o' })).toBe('offer');
    expect(farmRoute({ hour: 0, kind: 'month', ledger: createFarm().ledger })).toBeNull();
  });

  it('栽培：初めての症状の観察メモだけ時間を止め、2回目からは止めずにしばらくで閉じる。始める前の記録は出さない', () => {
    const run = startScenario('first');
    if (run.mode !== 'grow') throw new Error();
    const s: SimState = run.sim, out = sinks(), feed = new Feed(out);
    feed.grow(s);
    expect(out.notices.length + out.bubbles.length).toBe(0);
    // EC 0.6 から何もしない：EC 低の観察メモが出る
    for (let i = 0; i < 72 && !out.bubbles.length; i++) { tick(s); feed.grow(s); }
    const first = out.bubbles[0];
    expect(first.speaker).toContain('栽培日誌');
    expect(first.pause).toBe('stop');
    // 同じ種類の2回目
    const n = out.bubbles.length;
    for (let i = 0; i < 240 && out.bubbles.length === n && !s.result; i++) { tick(s); feed.grow(s); }
    const again = out.bubbles.slice(n).find(b => b.key.endsWith(first.key.split(':').at(-1)!));
    expect(again).toBeDefined();
    expect(again!.pause).toBeUndefined();
    expect(again!.ttl).toBeGreaterThan(0);
    expect(out.notices.some(n => n.text.startsWith('朝の記録'))).toBe(false);
  });

  it('栽培：手の操作は文ごとにまとめ、自動の操作は続けて起きた分を1つにまとめて数える', () => {
    const run = startScenario('first');
    if (run.mode !== 'grow') throw new Error();
    const s = run.sim, out = sinks(), feed = new Feed(out);
    feed.grow(s);
    for (let i = 0; i < 2; i++) applyCommand(s, { type: 'dose', target: s.setup.bed, supply: 'fertilizer', amount: 5 });
    feed.grow(s);
    expect(out.notices).toHaveLength(2);
    expect(out.notices[0].merge).toBe(out.notices[1].merge);
    setRules(s, templateRules(s.crop.id));
    for (let i = 0; i < 24; i++) tick(s);
    feed.grow(s);
    expect(out.notices.some(x => x.merge === 'auto' && x.text.startsWith('自動'))).toBe(true);
  });

  it('経営：申し出は受ける・断るのボタンつきの吹き出しで、押すと sim に答えを送る', () => {
    const f = createFarm(), out = sinks(), feed = new Feed(out), sent: unknown[] = [];
    feed.farm(f, c => sent.push(c));
    f.log.push({ hour: 1, kind: 'offer', offer: 'deli' });
    feed.farm(f, c => sent.push(c));
    const m = out.bubbles[0];
    expect(m.speaker).toContain('ファクス');
    expect(m.actions).toContain('data-ans="accept"');
    m.on!({ dataset: { ans: 'accept' } } as unknown as HTMLButtonElement);
    expect(sent).toEqual([{ type: 'accept', offer: 'deli' }]);
  });

  it('経営の記録は日ごとにまとめ、同じ時刻の同じ操作を1件に数える', () => {
    const f = createFarm();
    for (let i = 0; i < 3; i++) applyFarmCommand(f, { type: 'sow', rack: f.racks[0].id, slot: i, crop: 'radish' });
    for (let i = 0; i < 24; i++) farmTick(f);
    applyFarmCommand(f, { type: 'sow', rack: f.racks[0].id, slot: 3, crop: 'pea' });
    const html = logHtml(f);
    expect(html.indexOf('2日目（火）')).toBeGreaterThan(-1);
    expect(html.indexOf('1日目（月）')).toBeGreaterThan(html.indexOf('2日目（火）'));
    expect(html).toContain('ラディッシュを播いた ×3');
  });
});
