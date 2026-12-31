import { describe, expect, it } from 'vitest';
import { CROPS } from '../sim';
import { cropIcon, youngIcon } from './cropicons';

describe('作物の絵', () => {
  const ids = Object.keys(CROPS);

  it('どの作物にも、育った姿と若い芽の絵がある（作物を足したときの付け忘れを見つける）', () => {
    for (const id of ids) for (const f of [cropIcon, youngIcon]) {
      expect(f(id), id).not.toContain('undefined');
      expect(f(id), id).toMatch(/<(path|circle|ellipse|g)\b/);
    }
  });

  it('作物ごとに違う絵で、大きさは渡したとおり', () => {
    for (const f of [cropIcon, youngIcon]) expect(new Set(ids.map(id => f(id))).size).toBe(ids.length);
    expect(cropIcon(ids[0], 26)).toContain('width="26" height="26"');
  });

  it('収穫する部分の言葉が、どの作物にもある', () => {
    for (const id of ids) expect(CROPS[id].part, id).toMatch(/若い/);
  });
});
