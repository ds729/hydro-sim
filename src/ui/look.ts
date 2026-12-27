// 見た目の切り替え（「その他」の「見た目」）。明るい計器（既定）／制御盤（下の操作盤・タブ・丸いボタンを濃い色にし、数値を計器の文字にする）。
// 色は style.css の [data-look="panel"]。昼夜（端末のダークモード）とは別に選べる。
// 開いたときに明るい色が一瞬出ないよう、index.html の先頭でも同じ保存値を読んで付けている（KEY を変えたら両方直す）

export type Look = 'light' | 'panel';
const KEY = 'hydro-sim.look';
const LOOKS: [look: Look, label: string, title: string][] = [
  ['light', '明るい計器', '下の操作盤も明るい色にする'],
  ['panel', '制御盤', '下の操作盤を濃い色にし、数値を計器の文字で出す'],
];

/** 保存値の読み取り（知らない値は既定に戻す） */
export function parseLook(v: string | null): Look {
  return v === 'panel' ? 'panel' : 'light';
}

function load(): Look {
  try { return parseLook(localStorage.getItem(KEY)); } catch { return 'light'; }
}

/** 見た目のボタンを作り、保存値を画面に反映する。返す関数で外からも変えられる（確認用。保存もする） */
export function mountLook(el: HTMLElement): (look: Look) => void {
  const btns = LOOKS.map(([k, label, title]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = title;
    b.onclick = () => set(k);
    el.appendChild(b);
    return [k, b] as const;
  });
  const show = (look: Look) => {
    document.documentElement.dataset.look = look;
    for (const [k, b] of btns) b.classList.toggle('on', k === look);
  };
  const set = (look: Look) => {
    show(look);
    try { localStorage.setItem(KEY, look); } catch { /* 保存できなくても今回は効く */ }
  };
  show(load());
  return set;
}
