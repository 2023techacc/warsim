import { battleOf, divLabel, enemiesAt, hostile, visibleSet } from '../sim/engine';
import { alliesOf } from '../sim/pact';
import { rand, range } from '../sim/rng';
import { capOf } from '../sim/rules';
import type { Div, Side, State, WorldMap } from '../sim/types';
import { TINT, UNIT, UNIT_L } from './colors';

export const INK = '#24261b', GOLD = '#ffd23e';
/** 지형 그림의 배율. 큰 지도는 휴대폰이 그릴 수 있는 캔버스 크기를 넘지 않게 줄인다. */
const scaleOf = (M: WorldMap) => Math.min(2, Math.sqrt(12e6 / (M.w * M.h)));
const FONT = '"IBM Plex Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

export class MapView {
  g: CanvasRenderingContext2D; base: HTMLCanvasElement; paths: Path2D[];
  /** 관전 중이면 모든 나라의 목표를 그린다. */ spy = false;
  x = 0; y = 0; z = 1; W = 1; H = 1; dpr = 1; t = 0;
  /** 내 사단과, 직접 싸우는 중인 지역 */ mine = -1; live = -1; /** 훈련에서 가리키는 지역 */ mark = -1; /** 캠페인 임무의 목표 지역 */ goals: number[] = [];
  sel = -1; picked = new Set<number>();
  private pos = new Map<number, { x: number; y: number }>();
  private hits: { id: number; x: number; y: number; w: number; h: number }[] = [];
  private ptr = new Map<number, { x: number; y: number }>();
  private drag = 0; private ro: ResizeObserver;
  onTap: (prov: number, div: number) => void = () => {};

  constructor(public cv: HTMLCanvasElement, public M: WorldMap, private interactive: boolean) {
    this.g = cv.getContext('2d')!;
    this.paths = M.shapes.map((s) => { const p = new Path2D(); s.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; });
    this.base = this.paint();
    this.ro = new ResizeObserver(() => this.fit()); this.ro.observe(cv); this.fit();
    if (interactive) this.bind();
  }
  destroy() { this.ro.disconnect(); }

  private first = true;
  private fit() {
    const w = this.cv.clientWidth || 1, h = this.cv.clientHeight || 1;
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.cv.width = w * this.dpr; this.cv.height = h * this.dpr;
    if (this.first || !this.interactive) {
      this.z = this.interactive ? Math.max(Math.min(w / this.M.w, h / this.M.h), 0.5) : (w < 560 ? Math.max : Math.min)(w / this.M.w, h / this.M.h) * 0.99;
      this.x = this.M.w / 2; this.y = this.M.h / 2; this.first = w < 2;
    } else if (this.W > 2) { this.z *= Math.min(1.6, Math.max(0.6, Math.min(w / this.W, h / this.H))); }
    this.W = w; this.H = h; this.clamp();
  }
  private clamp() {
    const min = Math.min(this.W / this.M.w, this.H / this.M.h) * 0.9;
    this.z = Math.max(min, Math.min(3, this.z));
    const hw = this.W / 2 / this.z, hh = this.H / 2 / this.z;
    this.x = hw * 2 >= this.M.w ? this.M.w / 2 : Math.max(hw, Math.min(this.M.w - hw, this.x));
    this.y = hh * 2 >= this.M.h ? this.M.h / 2 : Math.max(hh, Math.min(this.M.h - hh, this.y));
  }
  focus(prov: number) { const p = this.M.provs[prov]; this.x = p.x; this.y = p.y; this.z = Math.max(this.z, 1); this.clamp(); }
  zoom(k: number, sx = this.W / 2, sy = this.H / 2) {
    const wx = (sx - this.W / 2) / this.z + this.x, wy = (sy - this.H / 2) / this.z + this.y;
    this.z *= k; this.clamp();
    this.x = wx - (sx - this.W / 2) / this.z; this.y = wy - (sy - this.H / 2) / this.z; this.clamp();
  }

  private bind() {
    const c = this.cv, at = (e: PointerEvent | WheelEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener('wheel', (e) => { e.preventDefault(); const p = at(e); this.zoom(Math.exp(-e.deltaY * 0.0014), p.x, p.y); }, { passive: false });
    c.addEventListener('pointerdown', (e) => { try { c.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ } this.ptr.set(e.pointerId, at(e)); if (this.ptr.size === 1) this.drag = 0; else this.drag = 99; });
    c.addEventListener('pointermove', (e) => {
      const o = this.ptr.get(e.pointerId);
      if (!o) return;
      const n = at(e);
      if (this.ptr.size === 1) {
        this.drag += Math.hypot(n.x - o.x, n.y - o.y);
        if (this.drag > 6) { this.x -= (n.x - o.x) / this.z; this.y -= (n.y - o.y) / this.z; this.clamp(); }
      } else {
        const q = [...this.ptr.entries()].find(([i]) => i !== e.pointerId)![1];
        this.zoom(Math.hypot(n.x - q.x, n.y - q.y) / Math.max(1, Math.hypot(o.x - q.x, o.y - q.y)), (n.x + q.x) / 2, (n.y + q.y) / 2);
      }
      this.ptr.set(e.pointerId, n);
    });
    const up = (e: PointerEvent) => {
      if (!this.ptr.delete(e.pointerId) || this.ptr.size || this.drag > 6 || e.type === 'pointercancel') return;
      const p = at(e), wx = (p.x - this.W / 2) / this.z + this.x, wy = (p.y - this.H / 2) / this.z + this.y;
      const u = this.hits.slice().reverse().find((h) => wx > h.x && wx < h.x + h.w && wy > h.y && wy < h.y + h.h);
      this.onTap(this.provAt(wx, wy), u ? u.id : -1);
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
  private provAt(x: number, y: number) {
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    return this.paths.findIndex((p) => this.g.isPointInPath(p, x, y));
  }

  /** 인쇄된 지형도 느낌의 바탕. 한 번만 그린다. */
  private paint() {
    const M = this.M, s = { rng: M.seed ^ 9 }, c = document.createElement('canvas');
    const SC = scaleOf(M); c.width = M.w * SC; c.height = M.h * SC;
    const g = c.getContext('2d')!; g.scale(SC, SC);
    g.fillStyle = '#6c98a4'; g.fillRect(0, 0, M.w, M.h);
    const coast = new Path2D();
    for (const b of M.borders) if (b.b < 0) b.line.forEach(([x, y], i) => (i ? coast.lineTo(x, y) : coast.moveTo(x, y)));
    g.lineJoin = g.lineCap = 'round';
    for (const [w, col] of [[74, '#76a2ad'], [48, '#84aeb6'], [24, '#9abfc2']] as const) { g.strokeStyle = col; g.lineWidth = w; g.stroke(coast); }
    // 해협을 건너는 뱃길
    g.strokeStyle = '#f2ead0'; g.lineWidth = 2.5; g.setLineDash([3, 9]);
    for (const p of M.provs) for (const n of p.sea) if (n > p.id) { const q = M.provs[n], bx = (p.y - q.y) * 0.1, by = (q.x - p.x) * 0.1; g.beginPath(); g.moveTo(p.x, p.y); g.quadraticCurveTo((p.x + q.x) / 2 + bx, (p.y + q.y) / 2 + by, q.x, q.y); g.stroke(); }
    g.setLineDash([]);
    g.save(); g.translate(5, 7); g.fillStyle = 'rgba(30,50,54,.45)'; for (const p of this.paths) g.fill(p); g.restore();
    for (const p of M.provs) {
      const path = this.paths[p.id];
      g.fillStyle = { plain: '#dccf9c', forest: '#c3c489', hill: '#cfb986', city: '#d6c8a2' }[p.terrain];
      g.fill(path); g.strokeStyle = g.fillStyle; g.lineWidth = 1; g.stroke(path);
      g.save(); g.clip(path);
      const free = (x: number, y: number) => Math.hypot((x - p.x) / 1.5, y - p.y) > 25;
      if (p.terrain === 'forest') {
        const ts = Array.from({ length: 46 }, () => [p.x + range(s, -72, 72), p.y + range(s, -72, 72)]).filter(([x, y]) => free(x, y)).sort((a, b) => a[1] - b[1]);
        for (const [x, y] of ts) { g.fillStyle = '#4f6a3a'; g.beginPath(); g.arc(x, y, 6.5, 0, 7); g.fill(); g.fillStyle = '#7b9352'; g.beginPath(); g.arc(x - 1.8, y - 2, 4, 0, 7); g.fill(); }
      } else if (p.terrain === 'hill') {
        for (let i = 0; i < 9; i++) {
          const x = p.x + range(s, -62, 62), y = p.y + range(s, -58, 58), r = range(s, 9, 17);
          if (!free(x, y)) continue;
          g.fillStyle = '#a98a59'; g.beginPath(); g.moveTo(x - r * 1.3, y + r * 0.6); g.quadraticCurveTo(x - r * 0.3, y - r * 1.5, x + r * 1.3, y + r * 0.6); g.fill();
          g.fillStyle = '#e5d3a0'; g.beginPath(); g.moveTo(x - r * 1.3, y + r * 0.6); g.quadraticCurveTo(x - r * 0.5, y - r * 1.3, x - r * 0.05, y - r * 0.52); g.quadraticCurveTo(x - r * 0.1, y, x - r * 0.3, y + r * 0.6); g.fill();
        }
      } else if (p.terrain === 'city') {
        for (let i = 0; i < 44; i++) {
          const x = p.x + Math.round(range(s, -5, 5)) * 11, y = p.y + Math.round(range(s, -4, 4)) * 10, w = range(s, 5, 9);
          g.fillStyle = 'rgba(50,40,24,.35)'; g.fillRect(x + 1.5, y + 2, w, 7); g.fillStyle = rand(s) < 0.3 ? '#b6583f' : '#8b7e66'; g.fillRect(x, y, w, 6.5);
        }
      } else for (let i = 0; i < 8; i++) {
        const x = p.x + range(s, -62, 50), y = p.y + range(s, -58, 50);
        g.save(); g.translate(x, y); g.rotate(range(s, -0.4, 0.4)); g.fillStyle = ['#cdbb74', '#c9cf92', '#e6dbaf'][i % 3]; g.fillRect(0, 0, 26, 17);
        g.strokeStyle = 'rgba(120,104,50,.35)'; g.lineWidth = 0.8; g.beginPath(); for (let k = 3; k < 17; k += 4) { g.moveTo(0, k); g.lineTo(26, k); } g.stroke(); g.restore();
      }
      g.restore();
    }
    g.strokeStyle = '#2f4a4e'; g.lineWidth = 2; g.stroke(coast);
    return c;
  }

  draw(S: State, me: Side | -1, dt: number) {
    this.t += dt;
    const { g, M, z } = this, D = this.dpr;
    g.setTransform(D, 0, 0, D, 0, 0); g.fillStyle = '#6c98a4'; g.fillRect(0, 0, this.W, this.H);
    g.setTransform(D * z, 0, 0, D * z, (this.W / 2 - this.x * z) * D, (this.H / 2 - this.y * z) * D);
    g.drawImage(this.base, 0, 0, M.w, M.h);
    const vis = me < 0 ? null : visibleSet(S, M, me as Side);
    const ui = Math.max(0.72, Math.min(1.7, 0.95 / Math.sqrt(z)));

    for (const p of M.provs) { g.globalAlpha = 0.46; g.fillStyle = TINT[S.owner[p.id]]; g.fill(this.paths[p.id]); if (vis && !vis.has(p.id)) { g.globalAlpha = 0.24; g.fillStyle = '#1d1c14'; g.fill(this.paths[p.id]); } }
    g.globalAlpha = 1;
    g.lineJoin = g.lineCap = 'round';
    const line = (l: [number, number][]) => { g.beginPath(); l.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
    g.strokeStyle = 'rgba(40,36,24,.42)'; g.lineWidth = 1.1;
    for (const b of M.borders) if (b.b >= 0 && S.owner[b.a] === S.owner[b.b]) line(b.line);
    for (const [w, col] of [[9, '#f7edc8'], [5, '#a31d12']] as const) { g.strokeStyle = col; g.lineWidth = w * Math.min(1.2, ui); for (const b of M.borders) if (b.b >= 0 && hostile(S, S.owner[b.a], S.owner[b.b])) line(b.line); }
    g.strokeStyle = 'rgba(36,38,27,.8)'; g.lineWidth = 2.6; for (const b of M.borders) if (b.b >= 0 && S.owner[b.a] !== S.owner[b.b] && !hostile(S, S.owner[b.a], S.owner[b.b])) line(b.line);
    if (this.sel >= 0) { g.strokeStyle = INK; g.lineWidth = 6; g.stroke(this.paths[this.sel]); g.strokeStyle = GOLD; g.lineWidth = 3; g.stroke(this.paths[this.sel]); }

    for (const q of this.goals) { const p = this.paths[q]; g.strokeStyle = INK; g.lineWidth = 9; g.stroke(p); g.strokeStyle = GOLD; g.lineWidth = 5; g.setLineDash([16, 11]); g.stroke(p); g.setLineDash([]); }
    if (this.mark >= 0) { const p = this.paths[this.mark]; g.globalAlpha = 0.28 + Math.sin(this.t * 5) * 0.16; g.fillStyle = GOLD; g.fill(p); g.globalAlpha = 1; g.strokeStyle = INK; g.lineWidth = 8; g.stroke(p); g.strokeStyle = GOLD; g.lineWidth = 4.5; g.stroke(p); }
    // 지명과 도시
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const p of M.provs) {
      if (!p.vp && z < 0.62) continue;
      const fs = (p.capital ? 17 : p.vp ? 14 : 11.5) * ui, y = p.y + 31 * Math.min(1.15, ui) + (p.vp ? 4 : 0);
      g.font = `${p.vp ? 700 : 600} ${fs}px ${FONT}`;
      g.lineWidth = 3.5 * ui; g.strokeStyle = 'rgba(247,239,210,.88)'; g.strokeText(p.name, p.x, y); g.fillStyle = INK; g.fillText(p.name, p.x, y);
      if (p.vp) {
        const w = g.measureText(p.name).width, sx = p.x - w / 2 - 10 * ui, r = (p.capital ? 7.5 : 5) * ui;
        g.fillStyle = TINT[p.home]; g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath();
        if (p.capital) for (let i = 0; i < 10; i++) { const a = -1.57 + i * 0.628, q = i & 1 ? r * 0.45 : r; g.lineTo(sx + Math.cos(a) * q, y + Math.sin(a) * q); } else g.arc(sx, y, r, 0, 7);
        g.closePath(); g.fill(); g.stroke();
      }
    }

    const shown = S.divs.filter((d) => d.alive && (!vis || !hostile(S, d.side, me) || vis.has(d.loc)));
    // 군단 목표 깃발
    if (me >= 0) S.sides[me as Side].obj.forEach((o, c) => {
      if (!o) return;
      const p = M.provs[o.target], x = p.x + (c ? 24 : -24), y = p.y - 24;
      g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y + 16); g.lineTo(x, y - 18); g.stroke();
      g.fillStyle = o.stance === 'attack' ? GOLD : '#f4ecd0'; g.beginPath(); g.moveTo(x, y - 18); g.lineTo(x + 21, y - 11); g.lineTo(x, y - 3); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = INK; g.font = `700 9px ${FONT}`; g.fillText(String(c + 1), x + 6, y - 10.5);
    });
    // 동맹 군단이 노리는 곳은 작은 깃발로, 동맹과 약속한 곳은 그 나라 색 고리로
    const flags = me >= 0 ? alliesOf(S, me as Side) : this.spy ? S.names.map((_, i) => i).filter((i) => !S.out[i]) : [];
    for (const i of flags) S.sides[i].obj.forEach((o, c) => {
      if (!o) return;
      const p = M.provs[o.target], x = p.x + (c ? 38 : -38), y = p.y - 8;
      g.strokeStyle = INK; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y + 10); g.lineTo(x, y - 12); g.stroke();
      g.fillStyle = TINT[i]; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 14, y - 7); g.lineTo(x, y - 2); g.closePath(); g.fill(); g.stroke();
    });
    for (const q of S.pacts ?? []) if (me < 0 ? this.spy : q.by === me || q.to === me) { const p = M.provs[q.prov]; g.strokeStyle = TINT[q.by === me ? q.to : q.by]; g.lineWidth = 6; g.setLineDash(q.on ? [] : [9, 8]); g.beginPath(); g.arc(p.x, p.y, 40, 0, 7); g.stroke(); g.setLineDash([]); }
    // 이동과 공격 화살표
    for (const d of shown) {
      if (d.moveTo < 0) continue;
      const a = M.provs[d.loc], b = M.provs[d.moveTo], hot = enemiesAt(S, d.moveTo, d.side).length > 0;
      if (me >= 0 && hostile(S, d.side, me) && !hot) continue;
      if (d.side === me && d.path.length) { g.strokeStyle = 'rgba(36,38,27,.6)'; g.lineWidth = 2.5; g.setLineDash([5, 7]); g.beginPath(); g.moveTo(b.x, b.y); for (const q of d.path) g.lineTo(M.provs[q].x, M.provs[q].y); g.stroke(); g.setLineDash([]); }
      const L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, off = (d.id % 3 - 1) * 9;
      const x0 = a.x + ux * 20 - uy * off, y0 = a.y + uy * 20 + ux * off, x1 = b.x - ux * 26 - uy * off, y1 = b.y - uy * 26 + ux * off;
      const mx = (x0 + x1) / 2 - uy * 12, my = (y0 + y1) / 2 + ux * 12;
      const shape = (w: number, col: string) => {
        g.strokeStyle = g.fillStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1 - ux * 8, y1 - uy * 8); g.stroke();
        const k = w * 1.15 + 3; g.beginPath(); g.moveTo(x1 + ux * 6, y1 + uy * 6); g.lineTo(x1 - ux * 9 - uy * k, y1 - uy * 9 + ux * k); g.lineTo(x1 - ux * 9 + uy * k, y1 - uy * 9 - ux * k); g.closePath(); g.fill();
      };
      shape(hot ? 11 : 7, '#f7edc8'); shape(hot ? 7.5 : 4, hot ? UNIT[d.side] : INK);
    }
    // 사단 말
    this.hits = [];
    const count = new Map<number, number>();
    const tot = new Map<number, number>();
    for (const d of shown) tot.set(d.loc, (tot.get(d.loc) ?? 0) + 1);
    for (const d of shown) {
      const i = count.get(d.loc) ?? 0; count.set(d.loc, i + 1);
      const n = tot.get(d.loc)!, a = M.provs[d.loc];
      let tx = a.x + (n > 1 ? ((i % 2) - 0.5) * 42 * ui : 0), ty = a.y - 4 - (n > 2 ? (i < 2 ? 15 : -15) * ui : 0);
      if (d.moveTo >= 0) { const b = M.provs[d.moveTo], k = d.prog * 0.5; tx += (b.x - a.x) * k; ty += (b.y - a.y) * k; }
      const q = this.pos.get(d.id) ?? { x: tx, y: ty }, k = Math.min(1, dt * 6);
      q.x += (tx - q.x) * k; q.y += (ty - q.y) * k; this.pos.set(d.id, q);
      this.counter(S, d, q.x, q.y, ui, me);
    }
    if (this.live >= 0) { const p = M.provs[this.live]; g.strokeStyle = GOLD; g.lineWidth = 4; g.beginPath(); g.arc(p.x, p.y, 44 + Math.sin(this.t * 5) * 4, 0, 7); g.stroke(); }
    // 포격: 포탄이 날아가 터지는 모습
    for (const s of S.shells ?? []) {
      if (vis && !vis.has(s.to)) continue;
      const a = M.provs[s.from], b = M.provs[s.to], up = Math.hypot(b.x - a.x, b.y - a.y) * 0.32;
      for (let i = 0; i < 3; i++) {
        const k = (this.t * 0.8 + i / 3 + s.from * 0.13) % 1, x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k - Math.sin(k * Math.PI) * up;
        if (!vis || vis.has(s.from)) { g.fillStyle = INK; g.beginPath(); g.arc(x, y, 3.4 * ui, 0, 7); g.fill(); g.fillStyle = TINT[s.side]; g.beginPath(); g.arc(x, y, 2 * ui, 0, 7); g.fill(); }
        const q = (k + 0.34) % 1, ex = b.x + Math.sin(i * 2.4 + s.from) * 24, ey = b.y + Math.cos(i * 2.4 + s.from) * 17 - 4;
        g.globalAlpha = 1 - q; g.fillStyle = '#ff9a3c'; g.beginPath(); g.arc(ex, ey, (5 + q * 13) * ui, 0, 7); g.fill(); g.fillStyle = '#fff2b0'; g.beginPath(); g.arc(ex, ey, 7 * (1 - q) * ui, 0, 7); g.fill(); g.globalAlpha = 1;
      }
    }
    // 교전 표시
    for (const b of S.battles) {
      if (vis && !vis.has(b.prov)) continue;
      const a = M.provs[S.divs[b.atk[0]].loc], p = M.provs[b.prov], x = p.x + (a.x - p.x) * 0.45, y = p.y + (a.y - p.y) * 0.45;
      const win = me < 0 || !hostile(S, b.atkSide, me) ? b.ratio : 1 / b.ratio, r = (13 + Math.sin(this.t * 7) * 1.5) * ui;
      g.fillStyle = me < 0 ? GOLD : win > 1.12 ? '#6fae4a' : win < 0.88 ? '#e0452c' : GOLD; g.strokeStyle = INK; g.lineWidth = 2;
      g.beginPath(); for (let i = 0; i < 16; i++) { const t = i * 0.3927, q = i & 1 ? r * 0.66 : r; g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q); } g.closePath(); g.fill(); g.stroke();
      g.lineWidth = 2.4 * ui; g.beginPath(); g.moveTo(x - 4 * ui, y - 4 * ui); g.lineTo(x + 4 * ui, y + 4 * ui); g.moveTo(x + 4 * ui, y - 4 * ui); g.lineTo(x - 4 * ui, y + 4 * ui); g.stroke();
    }
  }

  private counter(S: State, d: Div, cx: number, cy: number, ui: number, me: Side | -1) {
    const g = this.g, w = 37 * ui, h = 25 * ui, x = cx - w / 2, y = cy - h / 2;
    const mine = this.mine === d.id, on = this.picked.has(d.id);
    g.fillStyle = 'rgba(30,26,16,.4)'; g.fillRect(x + 2.5, y + 3.5, w, h + 6 * ui);
    if (mine || on) { g.fillStyle = INK; g.fillRect(x - 4.5, y - 4.5, w + 9, h + 15 * ui); g.fillStyle = GOLD; g.fillRect(x - 3, y - 3, w + 6, h + 12 * ui); }
    g.fillStyle = INK; g.fillRect(x - 1, y - 1, w + 2, h + 8 * ui);
    g.fillStyle = UNIT[d.side]; g.fillRect(x, y, w, h);
    const sw = 21 * ui, sh = 14 * ui, sx = x + 3.5 * ui, sy = y + (h - sh) / 2;
    g.fillStyle = UNIT_L[d.side]; g.fillRect(sx, sy, sw, sh); g.strokeStyle = INK; g.lineWidth = 1.3 * ui; g.beginPath();
    if (d.kind === 'inf') { g.moveTo(sx, sy); g.lineTo(sx + sw, sy + sh); g.moveTo(sx + sw, sy); g.lineTo(sx, sy + sh); } else if (d.kind === 'art') { g.fillStyle = INK; g.arc(sx + sw / 2, sy + sh / 2, 3.6 * ui, 0, 7); g.fill(); g.beginPath(); } else g.ellipse(sx + sw / 2, sy + sh / 2, sw * 0.36, sh * 0.29, 0, 0, 7);
    g.rect(sx, sy, sw, sh); g.stroke();
    g.fillStyle = '#fff8e2'; g.font = `700 ${12 * ui}px ${FONT}`; g.textAlign = 'center'; g.fillText(String(d.num), x + w - 6.2 * ui, y + h / 2 + 0.5);
    const bar = (i: number, v: number, c: string) => { g.fillStyle = '#4b4a3a'; g.fillRect(x, y + h + (0.8 + i * 3.2) * ui, w, 2.6 * ui); g.fillStyle = c; g.fillRect(x, y + h + (0.8 + i * 3.2) * ui, (w * v) / 100, 2.6 * ui); };
    bar(0, d.org, '#8fd05a'); bar(1, Math.min(100, (d.men / capOf(S, d)[0]) * 100), '#f0b43c');
    if (!d.supplied && (me < 0 || d.side === me)) { g.fillStyle = '#e0452c'; g.beginPath(); g.arc(x + w, y, 6 * ui, 0, 7); g.fill(); g.fillStyle = '#fff'; g.fillText('!', x + w, y + 0.5); }
    this.hits.push({ id: d.id, x: x - 3, y: y - 3, w: w + 6, h: h + 12 * ui });
  }
}
export const fightNote = (S: State, d: Div) => {
  const b = battleOf(S, d.id);
  return b ? (b.atk.includes(d.id) ? '공격 중' : '방어 중') : d.moveTo >= 0 ? '이동 중' : d.gun ? '포격 중' : d.dig > 0.6 ? '참호 구축' : '대기';
};
export const nameOf = divLabel;
