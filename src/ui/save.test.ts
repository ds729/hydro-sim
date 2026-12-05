import { describe, expect, it } from 'vitest';
import { createFarm, createSim, setRules, startScenario, templateRules, tick, type SimState } from '../sim';
import { farmPlan, farmRun, keepInBand, runToEnd } from '../sim/testplay';
import { load, pack, save, SAVE_KEY, SAVE_VERSION, unpack, type Game, type Store } from './save';

/** localStorage の代わり */
function memStore(limit = Infinity): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => { if (v.length > limit) throw new Error('QuotaExceededError'); data.set(k, v); },
    removeItem: k => { data.delete(k); },
  };
}

const game = (o: Partial<Game> = {}): Game => ({ mode: 'grow', speed: 4, s: createSim({ seed: 3 }), farm: createFarm({ seed: 5 }), task: null, ...o });
const roundTrip = (g: Game) => unpack(JSON.stringify(pack(g)))!;
const json = (x: unknown) => JSON.stringify(x);

describe('続きの保存（v1.3 区切り1）', () => {
  it('栽培：途中で保存して読み直しても、そのあとの進み方（乱数・停電・自動制御を含む）が保存しなかったときと同じ', () => {
    const a = createSim({ crop: 'broccoli', events: true, seed: 11 });
    setRules(a, templateRules('broccoli'));
    for (let i = 0; i < 90; i++) { keepInBand(a); tick(a); }
    const b = roundTrip(game({ s: a })).s as SimState;
    expect(json(b)).toBe(json(a));
    runToEnd(a);
    runToEnd(b);
    expect(b.result).toEqual(a.result);
    expect(json(b)).toBe(json(a));
  });

  it('経営：月の途中で保存して読み直しても、そのあとの1か月が同じ', () => {
    const plan = farmPlan(), a = createFarm({ events: true, seed: 7 });
    plan.setup(a);
    farmRun(a, 24 * 12, plan.each);
    const b = roundTrip(game({ mode: 'farm', farm: a })).farm;
    farmRun(a, 24 * 20, plan.each);
    farmRun(b, 24 * 20, plan.each);
    expect(b.cash).toBe(a.cash);
    expect(json(b)).toBe(json(a));
  });

  it('大きさ：栽培を最後まで＋経営を3か月でも 1MB に収まる（localStorage はおよそ 5MB。2026-12-05 に測って約 50KB）', () => {
    const s = createSim({ crop: 'pea', events: true, seed: 2 });
    for (let i = 0; i < 200 && !s.result; i++) { keepInBand(s); tick(s); }
    const plan = farmPlan(), f = createFarm({ events: true, seed: 2 });
    plan.setup(f);
    farmRun(f, 24 * 90, plan.each);
    const size = json(pack(game({ s, farm: f }))).length;
    expect(size).toBeLessThan(1_000_000);
  });

  it('終わった回は保存せず、次は同じ作物で始めから。症状診断は栽培に戻す', () => {
    const s = createSim({ crop: 'radish', seed: 1 });
    runToEnd(s);
    expect(s.result).toBeTruthy();
    const d = roundTrip(game({ s, mode: 'quiz' }));
    expect(d.s).toBeNull();
    expect(d.crop).toBe('radish');
    expect(d.mode).toBe('grow');
  });

  it('課題の途中は課題と課題の前の続きを保存し、終わった課題・症状診断の課題は課題の前の続きだけ', () => {
    const before = createSim({ crop: 'sunflower', seed: 4 });
    for (let i = 0; i < 30; i++) tick(before);
    const run = startScenario('thin', 9);
    if (run.mode !== 'grow') throw new Error();
    const task = { id: 'thin', finished: false, stash: { s: before, farm: null } };
    const d = roundTrip(game({ s: run.sim, task }));
    expect(d.task?.id).toBe('thin');
    expect(d.task?.stash.s?.hour).toBe(30);
    expect(d.s?.hour).toBe(run.sim.hour);

    const done = roundTrip(game({ s: run.sim, task: { ...task, finished: true } }));
    expect(done.task).toBeNull();
    expect(done.s?.crop.id).toBe('sunflower');

    const quiz = roundTrip(game({ mode: 'quiz', task: { id: 'diagnose', finished: false, stash: { s: before, farm: null } } }));
    expect(quiz.task).toBeNull();
    expect(quiz.mode).toBe('grow');
    expect(quiz.s?.hour).toBe(30);

    // 経営の課題：課題の前の経営を戻す
    const farmBefore = createFarm({ seed: 8 }), frun = startScenario('contract', 3);
    if (frun.mode !== 'farm') throw new Error();
    const fd = roundTrip(game({ mode: 'farm', farm: frun.farm, task: { id: 'contract', finished: true, stash: { s: before, farm: farmBefore } } }));
    expect(fd.task).toBeNull();
    expect(json(fd.farm)).toBe(json(farmBefore));
  });

  it('版が違う・壊れている・知らない作物や課題の保存は読まない（始めから）', () => {
    const ok = json(pack(game()));
    expect(unpack(ok)).not.toBeNull();
    expect(unpack(null)).toBeNull();
    expect(unpack('{')).toBeNull();
    expect(unpack(ok.replace(`"v":${SAVE_VERSION}`, `"v":${SAVE_VERSION + 1}`))).toBeNull();
    expect(unpack(json({ ...pack(game()), crop: 'tomato' }))).toBeNull();
    expect(unpack(json({ ...pack(game()), task: { id: 'nope', stash: { s: null, crop: 'radish', farm: null } } }))).toBeNull();
  });

  it('保存できない（容量を超えた）ときは失敗を返すだけで、前の保存は残る', () => {
    const st = memStore();
    expect(save(st, game())).toBe(true);
    const prev = st.data.get(SAVE_KEY);
    const small = memStore(10);
    small.data.set(SAVE_KEY, prev!);
    expect(save(small, game())).toBe(false);
    expect(small.data.get(SAVE_KEY)).toBe(prev);
    expect(load(st)?.crop).toBe('radish');
  });
});

