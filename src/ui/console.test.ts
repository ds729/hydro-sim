import { describe, expect, it } from 'vitest';
import { applyCommand, createSim, cropSpec, startOutage, tick } from '../sim';
import { CameraRig } from '../render/camera';
import { leftText, tipOf } from './hud';
import { parseLook } from './look';
import { bandState, bandTrack, pct } from './meters';
import { settle } from './sheet';
import { toggled } from './speed';
import { TOOLS } from './tools';

describe('操作盤（v1.4）', () => {
  it('メーター：適正帯の中・外・大きく外れを分け、目盛りの端で止める', () => {
    const b = [0.4, 0.8, 1.6, 2.4];
    expect([0.8, 1.6, 0.6, 2.0, 0.3, 2.5].map(v => bandState(v, b))).toEqual(['ok', 'ok', 'wa', 'wa', 'ng', 'ng']);
    expect(pct(-1, 0, 3)).toBe(0);
    expect(pct(9, 0, 3)).toBe(100);
    expect(bandTrack([0, 0.75, 1.5, 3], 0, 3)).toContain('var(--tg) 0 50.0%');
    expect(bandTrack(null, 0, 3)).toBe('var(--tk)');
  });

  it('速度：押すと止まり、もう一度で前の速さに戻る', () => {
    expect(toggled(16, 16)).toBe(0);
    expect(toggled(0, 16)).toBe(16);
  });

  it('見た目：知らない保存値は明るい計器に戻す', () => {
    expect([null, 'light', 'panel', 'x'].map(parseLook)).toEqual(['light', 'light', 'panel', 'light']);
  });

  it('引き出し：速く弾いたらその向き、ゆっくりなら半分を越えたかで決める', () => {
    expect(settle(20, 300, 1)).toBe(true);
    expect(settle(280, 300, -1)).toBe(false);
    expect(settle(160, 300, 0.1)).toBe(true);
    expect(settle(140, 300, 0)).toBe(false);
  });

  it('収穫までの残り：始めは作物の日数、育ち終わりは 1日以内', () => {
    const s = createSim({ crop: 'radish' }), spec = cropSpec(s);
    s.crop.growth = 0;
    expect(leftText(s, spec)).toBe(`収穫まで 約${spec.days}日`);
    s.crop.growth = 0.95;
    expect(leftText(s, spec)).toBe('収穫まで 1日以内');
  });

  it('助言：外れた要因を出し、直す資材を入れたら混ざるのを待つ文に変わる', () => {
    const s = createSim({ crop: 'radish' }), spec = cropSpec(s);
    // 放っておいて最初に適正帯を外れるまで進める
    let n = 0;
    while (tipOf(s, spec).state === 'ok' && n++ < 150) tick(s);
    const t = tipOf(s, spec);
    expect(t.title).toMatch(/^(EC|pH|液量) が(低い|高い)$/);
    const key = { 'EC が低い': '1', 'EC が高い': '2', 'pH が高い': '3', 'pH が低い': '4', '液量 が低い': '2' }[t.title]!;
    applyCommand(s, TOOLS.find(x => x.key === key)!.command);
    applyCommand(s, TOOLS.find(x => x.key === key)!.command);
    expect(tipOf(s, spec).title).toBe('混ざるのを待っています');
    startOutage(s.facility, 3);
    expect(tipOf(s, spec).title).toBe('停電中');
  });
});

describe('カメラの2本指（v1.4）', () => {
  const rig = () => {
    const r = new CameraRig();
    r.setViewport(400, 700, [[10, 80, 390, 500]]);
    r.goTo('全景', true);
    r.update();
    return r;
  };
  /** 画面の点の下にある所を、カメラの座標（m）で返す */
  const under = (r: CameraRig, x: number, y: number) => {
    const c = r.camera, v = c.view!;
    return [(x - 200 + v.offsetX) / c.zoom, (y - 350 + v.offsetY) / c.zoom];
  };

  it('指の下の物が指に付いて動き、そこを中心に拡大する', () => {
    const r = rig(), a = under(r, 150, 300);
    r.pinch(150, 300, 20, -10, 1.5);
    r.update();
    const b = under(r, 170, 290);
    expect(b[0]).toBeCloseTo(a[0], 5);
    expect(b[1]).toBeCloseTo(a[1], 5);
    expect(r.moved).toBe(true);
  });

  it('大きさは決めた範囲で止まり、遠くへ動かしても見失わず、戻すと元の見え方になる', () => {
    const r = rig(), z = r.camera.zoom;
    r.pinch(200, 350, 0, 0, 100);
    r.update();
    expect(r.camera.zoom / z).toBeCloseTo(5, 5);
    r.reset();
    for (let i = 0; i < 200; i++) r.update();
    expect(r.moved).toBe(false);
    expect(r.camera.zoom / z).toBeCloseTo(1, 3);
    const x = r.camera.view!.offsetX;
    r.pinch(200, 350, 5000, 0, 1);
    r.update();
    expect(Math.abs(r.camera.view!.offsetX - x)).toBeLessThanOrEqual(200.001);
  });

  it('部品の出入りで 3D の領域が変わっても、動かした分は残る', () => {
    const r = rig();
    r.pinch(200, 350, 60, 0, 1);
    r.setViewport(400, 700, [[10, 120, 390, 500]]);
    expect(r.moved).toBe(true);
  });
});
