import type { Ev } from './types';
/** 음원 파일 없이 합성한 소리. 첫 클릭 뒤에만 켜진다. */
let ctx: AudioContext | null = null, noise: AudioBuffer | null = null, out: GainNode | null = null;
export let muted = false;
export function setMuted(m: boolean) { muted = m; if (out) out.gain.value = m ? 0 : 0.5; }
export function wake() {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createGain(); out.gain.value = muted ? 0 : 0.5; out.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    void ctx.resume().catch(() => {});
  } catch { ctx = null; }
}
function burst(vol: number, freq: number, dur: number, type: BiquadFilterType = 'lowpass') {
  if (!ctx || !noise || !out || muted || vol < 0.012) return;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
  s.buffer = noise; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.25), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5, dur);
}
function tone(vol: number, a: number, b: number, dur: number) {
  if (!ctx || !out || muted) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.frequency.setValueAtTime(a, t); o.frequency.exponentialRampToValueAtTime(b, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur);
}
let budget = 0, stamp = 0;
export function play(e: Ev, px: number, py: number, me: number) {
  const mine = e.hu === me;
  const now = performance.now();
  if (now - stamp > 50) { stamp = now; budget = 7; }
  const near = mine ? 1 : 1 / (1 + Math.hypot(e.x - px, e.y - py) / 190);
  if (!mine && (e.k === 'shot' || e.k === 'boom') && budget-- <= 0) return;
  switch (e.k) {
    case 'shot': burst((e.cls === 'rifle' ? 0.5 : 0.3) * near * near, e.cls === 'rifle' ? 3600 : 2500, e.cls === 'rifle' ? 0.17 : 0.09); break;
    case 'boom': burst(1.1 * near, 700, 0.75); tone(0.5 * near, 90, 32, 0.4); break;
    case 'cannon': burst(0.9 * near, 1300, 0.4); break;
    case 'hit': tone(0.12, 1500, 900, 0.05); break;
    case 'kill': tone(0.16, 900, 1700, 0.09); break;
    case 'hurt': burst(0.35, 420, 0.13); break;
    case 'reload': burst(0.1, 4200, 0.04, 'highpass'); break;
    case 'cap': tone(0.14, 520, 780, 0.22); break;
    case 'dead': tone(0.25, 260, 70, 0.6); break;
  }
}
