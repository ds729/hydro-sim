import type { Plugin } from 'vite';
/** 取っておく一覧と版を作る（index.html はページの URL「./」「guide/」で取っておく） */
export function precache(files: string[], read: (f: string) => string | Uint8Array): { list: string[]; version: string };
/** ビルドの最後に dist/sw.js を書く */
export function pwa(): Plugin;
