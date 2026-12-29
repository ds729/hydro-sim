// 線画のアイコン（自作、1セット）。24×24 の枠に線だけで描き、色は文字の色（currentColor）に合わせる

const PATHS = {
  // 道具
  flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M7.5 15h9"/>',
  drop: '<path d="M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z"/>',
  down: '<path d="M12 4v15M6 13l6 6 6-6"/>',
  up: '<path d="M12 20V5M6 11l6-6 6 6"/>',
  swap: '<path d="M4 11a8 8 0 0 1 14-4l2 2M20 4v5h-5M20 13a8 8 0 0 1-14 4l-2-2M4 20v-5h5"/>',
  // タブ
  sprout: '<path d="M12 21v-9M12 12C12 7 8 5 4 5c0 5 3 7 8 7zM12 14c0-4 3-6 8-6 0 4-3 6-8 6z"/>',
  chart: '<path d="M4 4v16h16M8 15l4-5 3 3 5-7"/>',
  flag: '<path d="M6 21V4M6 5h12l-3 4 3 4H6"/>',
  book: '<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
  shelf: '<path d="M5 3v18M19 3v18M5 7h14M5 13h14M5 19h14"/>',
  // 3D の上のボタン
  camera: '<path d="M4 8h4l2-3h4l2 3h4v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  // 時計・その他
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  // 図鑑・課題
  check: '<path d="M5 13l5 5 9-11"/>',
  pump: '<circle cx="11" cy="13" r="6"/><path d="M11 7h8v4M7 19l-1 2M15 19l1 2M11 10v3l2 2"/>',
  bulb: '<path d="M9 17c0-3-3-4-3-8a6 6 0 0 1 12 0c0 4-3 5-3 8zM10 21h4"/>',
  gauge: '<path d="M4 17a8.5 8.5 0 1 1 16 0M12 15l4-5"/><circle cx="12" cy="16" r="1.5"/>',
  tank: '<ellipse cx="12" cy="6" rx="6.5" ry="2.5"/><path d="M5.500 6v12c0 1.400 2.900 2.500 6.500 2.500s6.500-1.100 6.500-2.500V6M5.500 12c0 1.400 2.900 2.500 6.500 2.500s6.500-1.100 6.500-2.500"/>',
  sliders: '<path d="M4 7h8M16 7h4M4 17h4M12 17h8"/><circle cx="14" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  snow: '<path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9"/>',
  battery: '<path d="M3 8h15v8H3zM21 11v2M7 11v2M11 11v2"/>',
  wrench: '<path d="M15 4a5 5 0 0 0-5 7l-6 6 3 3 6-6a5 5 0 0 0 7-5l-3 2-3-3z"/>',
  stop: '<circle cx="12" cy="12" r="8.500"/><path d="M6 6l12 12"/>',
  mail: '<path d="M3 6h18v12H3zM3 7l9 7 9-7"/>',
  box: '<path d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9"/>',
  // 経営の記録
  basket: '<path d="M4 10h16l-2 9H6zM8 10l3-6M16 10l-3-6"/>',
  truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z"/><circle cx="7.500" cy="17.500" r="2"/><circle cx="17" cy="17.500" r="2"/>',
  bin: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
  warn: '<path d="M12 4l9 16H3zM12 10v4.500M12 17.300v.2"/>',
  cup: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4c0 3 1.500 5 4 5M16 6h4c0 3-1.500 5-4 5M12 14v4M8 20h8"/>',
  yen: '<path d="M6 4l6 8 6-8M12 12v8M7 13h10M7 17h10"/>',
} as const;
export type IconName = keyof typeof PATHS;

/** アイコンの SVG。w は線の太さ */
export const icon = (name: IconName, size = 24, w = 2): string =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
