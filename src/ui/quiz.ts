// 症状診断モードの画面：左上は何問目か（#qh）と作物（#qz）だけにして、選択肢・答え合わせ・結果は操作盤の道具の位置（#qb）に入れ替えて出す
// （答え合わせのあいだも苗を隠さず、説明と見比べられるように）

import {
  answerQuiz, causeKey, createQuiz, CROPS, diagnose, nextQuestion, QUIZ_CAUSES, questionSim, quizScore,
  type Cause, type Factor, type Quiz, type SimState,
} from '../sim';
import { cropIcon } from './cropicons';
import { icon } from './icons';
import { shortName } from './result';
import { symptomDot, symptomOf } from './symptoms';
import { markSeen } from './zukan';

const $ = (id: string) => document.getElementById(id)!;

/** 答え合わせで出すセンサの値 [要因, 表示名, 単位, 小数桁] */
const READINGS: [Factor, string, string, number][] = [['ec', 'EC', '', 2], ['ph', 'pH', '', 2], ['water', '液量', 'L', 2]];

export class QuizPanel {
  private quiz: Quiz | null = null;
  private current: SimState | null = null;
  /** 結果の「もう一周」で呼ぶ（課題中は課題をはじめから。省くと新しい問題で1周） */
  again: (() => void) | null = null;
  /** 1周を終えたとき（自己ベストの記録）。結果に添える html を返す */
  onDone: ((score: number, of: number) => string) | null = null;

  constructor(private onExit: () => void) {
    // 選択肢は文字だけ（症状の色の丸は葉の色なので、付けると答えが分かってしまう）
    $('qb').innerHTML = '<div id="qo"><p class="qq"><b>原因はどれ？</b><small>葉の色・大きさ・しおれと、根の色で見分ける</small></p><div class="g"></div></div><div id="qe"></div>';
    const box = $('qo').querySelector('.g')!;
    for (const c of QUIZ_CAUSES) {
      const b = document.createElement('button'), sy = symptomOf(c);
      b.innerHTML = `${sy.label}<small>${sy.name}</small>`;
      b.onclick = () => this.answer(c);
      box.appendChild(b);
    }
  }

  /** 操作盤の中身：選択肢（null）か、答え合わせ・結果の HTML */
  private panel(html: string | null) {
    $('qo').style.display = html === null ? '' : 'none';
    $('qe').style.display = html === null ? 'none' : '';
    $('qe').innerHTML = html ?? '';
    $('qb').scrollTo?.(0, 0);
  }

  get active(): boolean { return this.quiz !== null; }
  /** 描画する栽培槽（今の問題） */
  get sim(): SimState | null { return this.current; }
  /** 答える前はセンサの表示を伏せる */
  get blind(): 'quiz' | false { return !!this.quiz && this.quiz.index < this.quiz.questions.length && !this.quiz.answers[this.quiz.index] && 'quiz'; }
  get state(): Quiz | null { return this.quiz; }

  /** 1周を始める */
  start(seed: number): void {
    this.quiz = createQuiz(seed);
    this.show();
  }

  /** 作ってある1周を始める（課題の出題） */
  load(z: Quiz): void {
    this.quiz = z;
    this.show();
  }

  stop(): void {
    this.quiz = this.current = null;
  }

  /** 選択肢で答える（確認用の口からも使う） */
  answer(c: Cause): void {
    const z = this.quiz;
    if (!z || answerQuiz(z, c) === null) return;
    this.reveal();
  }

  next(): void {
    if (!this.quiz) return;
    if (nextQuestion(this.quiz)) this.show(); else this.summary();
  }

  private show() {
    const z = this.quiz!, q = z.questions[z.index];
    this.current = questionSim(q);
    $('qh').textContent = `症状診断 ${z.index + 1} / ${z.questions.length}`;
    $('qz').innerHTML = `<b>${cropIcon(q.crop)}${shortName(CROPS[q.crop].name)}</b>（生育 ${Math.round(q.growth * 100)}%）が弱っている`;
    this.panel(null);
  }

  private reveal() {
    const z = this.quiz!, q = z.questions[z.index], a = z.answers[z.index]!, sy = symptomOf(q.cause), key = causeKey(q.cause);
    markSeen('symptoms', key);
    const right = causeKey(a) === key, { values } = diagnose(this.current!), bands = CROPS[q.crop].bands;
    const read = ([k, label, unit, d]: (typeof READINGS)[number]) => `${label} ${values[k].toFixed(d)}${unit}`;
    const [mine, rest] = [READINGS.filter(r => r[0] === q.cause.factor), READINGS.filter(r => r[0] !== q.cause.factor)];
    const b = bands[q.cause.factor], last = z.index === z.questions.length - 1, jw = (k: string, v: string) => `<div class="jw"><i>${k}</i>${v}</div>`;
    this.panel(`<div class="qr ${right ? 'ok' : 'ng'}">${icon(right ? 'check' : 'close', 22)}${right ? '正解' : `残念。答えたのは${symptomOf(a).label}`}</div>`
      + `<p class="qq">${symptomDot(key)}<b>${sy.label}（${sy.name}）</b> ${mine.map(read).join('')}<small class="jb">適正 ${b[1].toFixed(1)}〜${b[2].toFixed(1)}${mine[0]?.[2] ?? ''}</small></p>`
      + jw('見た目', sy.look) + jw('なぜ', sy.why) + jw('対処', sy.fix)
      + `<small class="qs">ほかの値：${rest.map(read).join('・')}</small>`
      + `<button id="qn" class="wd on">${last ? '結果を見る' : '次の問題'}</button>`);
    $('qn').onclick = () => this.next();
  }

  private summary() {
    // 描画は最後の問題の栽培槽のまま（答え合わせ後なのでセンサも見える）
    const z = this.quiz!, n = z.questions.length, sc = quizScore(z);
    $('qh').textContent = '症状診断 結果';
    $('qz').innerHTML = '';
    const rows = z.questions.map((q, i) => {
      const a = z.answers[i]!, ok = causeKey(a) === causeKey(q.cause), sy = symptomOf(q.cause);
      return `<li class="${ok ? 'ok' : 'ng'}">${icon(ok ? 'check' : 'close', 18)}<span>${shortName(CROPS[q.crop].name)}：${sy.label}（${sy.name}）${ok ? '' : `<small>答えたのは${symptomOf(a).label}</small>`}</span></li>`;
    }).join('');
    this.panel(`<div class="qr">${n}問中 ${sc}問正解${sc === n ? '（全問正解）' : ''}</div>${this.onDone?.(sc, n) ?? ''}<ul class="ql">${rows}</ul>`
      + '<div class="g"><button id="qg" class="on">もう一周</button><button id="qx">栽培に戻る</button></div>');
    $('qg').onclick = () => (this.again ? this.again() : this.start(Date.now()));
    $('qx').onclick = () => this.onExit();
  }
}
