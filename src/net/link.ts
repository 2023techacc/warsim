import { Peer, type DataConnection, type PeerOptions } from 'peerjs';

/** 한 사람과의 연결. 내용은 항상 JSON 문자열이라 어떤 통신 수단으로도 바꿔 끼울 수 있다. */
export interface Link { send(m: unknown): void; close(): void; onMsg: (m: Record<string, unknown>) => void; onClose: () => void; seen: number }
export interface Room { code: string; close(): void }

const PREFIX = 'janggun-byeongsa-';
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (v) => ABC[v % ABC.length]).join('');
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

/** 주소에 ?peer=호스트:포트를 붙이면 직접 띄운 중개 서버를 쓴다. */
function options(): PeerOptions {
  const m = /^([\w.-]+):(\d+)$/.exec(new URLSearchParams(location.search).get('peer') ?? '');
  return m ? { host: m[1], port: Number(m[2]), path: '/', secure: location.protocol === 'https:' } : {};
}
const WHY: Record<string, string> = {
  'peer-unavailable': '그 코드의 방을 찾지 못했습니다. 코드를 확인하거나 방장이 접속해 있는지 물어보십시오.',
  'browser-incompatible': '이 브라우저는 친구와 하기를 지원하지 않습니다.',
  network: '중개 서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 다시 시도하십시오.',
};
const explain = (t: string) => WHY[t] ?? WHY.network;

function wrap(c: DataConnection): Link {
  let shut = false;
  const link: Link = {
    seen: performance.now(), onMsg: () => {}, onClose: () => {},
    send(m) { if (c.open) try { void c.send(JSON.stringify(m)); } catch { /* 닫히는 중 */ } },
    close() { c.close(); },
  };
  const end = () => { if (!shut) { shut = true; link.onClose(); } };
  c.on('data', (d) => {
    link.seen = performance.now();
    if (typeof d !== 'string' || d.length > 4e6) return;
    let m: unknown;
    try { m = JSON.parse(d); } catch { return; }
    if (m && typeof m === 'object') link.onMsg(m as Record<string, unknown>);
  });
  c.on('close', end); c.on('error', end);
  return link;
}

export function openRoom(onLink: (l: Link) => void, tries = 3): Promise<Room> {
  return new Promise((ok, fail) => {
    const code = makeCode(), p = new Peer(PREFIX + code, options());
    let live = false;
    const wait = setTimeout(() => { if (!live) { p.destroy(); fail(new Error(explain('network'))); } }, 15000);
    p.on('open', () => { live = true; clearTimeout(wait); ok({ code, close: () => p.destroy() }); });
    p.on('connection', (c) => c.on('open', () => onLink(wrap(c))));
    // 중개 서버와 끊겨도 이미 붙은 사람은 그대로다. 새 손님을 위해 다시 붙는다.
    p.on('disconnected', () => { if (live && !p.destroyed) setTimeout(() => { if (!p.destroyed) p.reconnect(); }, 3000); });
    p.on('error', (e) => {
      if (live) return;
      clearTimeout(wait); p.destroy();
      if (e.type === 'unavailable-id' && tries > 0) openRoom(onLink, tries - 1).then(ok, fail); else fail(new Error(explain(e.type)));
    });
  });
}
export function enterRoom(code: string): Promise<Link> {
  return new Promise((ok, fail) => {
    const p = new Peer(options());
    let live = false;
    const stop = (t: string) => { if (live) return; clearTimeout(wait); p.destroy(); fail(new Error(explain(t))); };
    const wait = setTimeout(() => { if (!live) { p.destroy(); fail(new Error('방장과 연결하지 못했습니다. 회사나 학교 네트워크가 막는 경우가 있으니 다른 인터넷으로 시도해 보십시오.')); } }, 20000);
    p.on('error', (e) => stop(e.type));
    p.on('open', () => {
      const c = p.connect(PREFIX + code, { reliable: true });
      c.on('open', () => {
        live = true; clearTimeout(wait);
        const l = wrap(c), close = l.close;
        l.close = () => { close(); setTimeout(() => p.destroy(), 200); };
        ok(l);
      });
    });
  });
}

/** 탭이 가려져도 방장의 시계가 멈추지 않도록 워커로 박자를 센다. */
export function steadyClock(fn: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return () => { w.terminate(); URL.revokeObjectURL(url); };
  } catch { const t = setInterval(fn, 250); return () => clearInterval(t); }
}
