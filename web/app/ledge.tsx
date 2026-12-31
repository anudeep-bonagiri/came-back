'use client';

// The roof ledge: one canvas of pigeons over a drawn skyline, and Roost on the coop.
// The page hands in one true or false per pigeon (true = red leg band = came back after a close).
// Shooing sends every pigeon up. The banded ones circle and land on their own spot again.

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { ReactNode } from 'react';

const INK = '#14222E';
const SLATE = '#41576A';
const BAND = '#B02A06';
const BEAK = '#7FA3BD';
const LIGHT = '#F2F8FC';

const PERCH = 27; // the width in px one pigeon needs on the ledge
const EDGE = 14;

// How many pigeons fit on a ledge this wide.
export function capacity(width: number): number {
  return Math.max(5, Math.min(26, Math.floor((width - EDGE * 2) / PERCH)));
}

type State = 'in' | 'sit' | 'burst' | 'away' | 'loop' | 'home' | 'gone';
type Bird = {
  band: boolean;
  hx: number; x: number; y: number; vx: number; vy: number;
  state: State; t: number;
  delay: number; pending: State | null;
  dir: number; face: number; homeFace: number;
  flap: number; rate: number;
  way: { x: number; y: number }[]; wi: number;
  idleAt: number; peck: number; squash: number; phase: number;
};

export type LedgeHandle = { shoo: (clientX?: number) => boolean };
type Props = {
  flags: boolean[];
  flockKey: string;
  bandLate?: boolean;
  onSettle?: (left: number) => void;
  children?: ReactNode;
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const FLYING: State[] = ['in', 'burst', 'away', 'loop', 'home'];

export const Ledge = forwardRef<LedgeHandle, Props>(function Ledge({ flags, flockKey, bandLate, onSettle, children }, ref) {
  const sky = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const roost = useRef<SVGSVGElement>(null);
  const pupils = useRef<SVGGElement>(null);
  const settle = useRef(onSettle);
  settle.current = onSettle;
  const engine = useRef<{ setFlock: (f: boolean[], late: boolean) => void; shoo: (x?: number) => boolean } | null>(null);

  useImperativeHandle(ref, () => ({ shoo: (x) => engine.current?.shoo(x) ?? false }), []);

  useEffect(() => {
    const cv = canvas.current!;
    const box = sky.current!;
    const ctx = cv.getContext('2d')!;
    const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, ledgeY = 0, scale = 0.5, speed = 1, roomy = false;
    let birds: Bird[] = [];
    let leaving: Bird[] = [];
    let shooing = false;
    let raf = 0, last = 0, seen = true;
    let eye = { x: 0, y: 1 };
    let roostAt = { x: 0, y: 0 };
    const timers: number[] = [];

    function place() {
      const n = birds.length;
      const gap = Math.min((W - EDGE * 2) / Math.max(n, 1), 64);
      const left = (W - gap * n) / 2;
      scale = clamp(gap / 62, 0.46, 0.6);
      roomy = gap > 52; // only turn a pigeon round where it will not sit on its neighbour's head
      birds.forEach((b, i) => {
        b.hx = left + gap * (i + 0.5);
        if (b.state === 'sit') { b.x = b.hx; b.y = ledgeY; if (!roomy) b.face = 1; }
      });
    }

    function size() {
      const r = box.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      W = r.width; H = r.height; ledgeY = H - 1;
      speed = clamp(H / 440, 0.85, 1.5);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const rr = roost.current?.getBoundingClientRect();
      if (rr) roostAt = { x: rr.left - r.left + rr.width / 2, y: rr.top - r.top + rr.height * 0.3 };
      place();
      draw(performance.now() / 1000);
    }

    function make(band: boolean): Bird {
      const face = Math.random() < 0.22 ? -1 : 1;
      return {
        band, hx: 0, x: 0, y: 0, vx: 0, vy: 0, state: 'sit', t: 0, delay: 0, pending: null,
        dir: 1, face, homeFace: face, flap: rand(0, 6), rate: rand(38, 46), way: [], wi: 0,
        idleAt: rand(0.6, 5), peck: 0, squash: 0, phase: rand(0, 6),
      };
    }

    function setFlock(next: boolean[], late: boolean) {
      const quiet = still();
      // The pigeons already here leave for good. They are not part of the new count.
      if (!quiet) {
        for (const b of birds) {
          if (b.state === 'gone') continue;
          b.dir = b.x < W / 2 ? -1 : 1;
          if (b.state === 'sit') { b.vy = -rand(300, 420) * speed; b.vx = b.dir * rand(60, 160); }
          b.state = 'away'; b.pending = null; b.t = 0;
          leaving.push(b);
        }
      }
      shooing = false;
      birds = next.map(make);
      place();
      for (const b of birds) {
        if (quiet) { b.x = b.hx; b.y = ledgeY; continue; }
        b.state = 'gone';
        b.pending = 'in';
        b.delay = rand(0.15, 0.95) + (late && b.band ? 0.4 : 0);
        b.x = clamp(b.hx + rand(-0.5, 0.5) * W, -40, W + 40);
        b.y = -rand(40, 140);
        b.vx = (b.hx - b.x) * 0.4; b.vy = rand(120, 220) * speed;
      }
      wake();
    }

    function shoo(clientX?: number): boolean {
      const sitting = birds.filter((b) => b.state === 'sit' && !b.pending);
      if (!sitting.length) return false;
      const r = box.getBoundingClientRect();
      const ox = clientX == null ? W / 2 + rand(-40, 40) : clientX - r.left;
      setRoost('startle', 700);
      if (still()) {
        for (const b of sitting) if (!b.band) b.state = 'gone';
        draw(0);
        settle.current?.(birds.filter((b) => b.state === 'sit').length);
        return true;
      }
      shooing = true;
      for (const b of sitting) {
        const away = b.hx - ox;
        b.dir = Math.abs(away) < 12 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(away);
        b.pending = 'burst';
        b.delay = 0.03 + (Math.abs(away) / W) * 0.34 + rand(0, 0.07);
        b.squash = 1; // a crouch before the jump
      }
      wake();
      return true;
    }

    function enter(b: Bird, s: State) {
      b.state = s; b.t = 0; b.pending = null;
      if (s === 'burst') {
        b.vy = -rand(380, 540) * speed;
        b.vx = b.dir * rand(70, 210);
        b.squash = 0;
      }
      if (s === 'loop') {
        // Out wide, back across over the roof, then home: a full circle over the same building.
        // It heads for the side with more sky, so a narrow phone screen still gets a wide circle.
        const side = b.hx < W / 2 ? 1 : -1;
        const out = clamp(b.hx + side * rand(0.22, 0.48) * W, 30, W - 30);
        const over = clamp(b.hx - side * rand(0.1, 0.22) * W, 30, W - 30);
        b.way = [{ x: out, y: H * rand(0.1, 0.42) }, { x: over, y: H * rand(0.3, 0.55) }];
        b.wi = 0;
      }
    }

    function steer(b: Bird, tx: number, ty: number, top: number, force: number, dt: number, arrive: boolean) {
      const dx = tx - b.x, dy = ty - b.y;
      const d = Math.hypot(dx, dy) || 1;
      const want = arrive ? Math.min(top, d * 3.4 + 26) : top;
      let ax = (dx / d) * want - b.vx, ay = (dy / d) * want - b.vy;
      const a = Math.hypot(ax, ay) || 1;
      const lim = Math.min(a * 6, force);
      ax = (ax / a) * lim; ay = (ay / a) * lim;
      b.vx += ax * dt; b.vy += ay * dt;
      return d;
    }

    function step(b: Bird, dt: number) {
      b.t += dt;
      if (b.pending) {
        b.delay -= dt;
        if (b.delay <= 0) enter(b, b.pending);
        else return;
      }
      if (b.state === 'sit') {
        b.squash = Math.max(0, b.squash - dt * 5);
        b.idleAt -= dt;
        if (b.peck > 0) b.peck = Math.max(0, b.peck - dt * 1.7);
        if (b.idleAt <= 0) {
          b.idleAt = rand(1.6, 6.5);
          if (!roomy || Math.random() < 0.55) b.peck = 1; else b.face = -b.face;
        }
        return;
      }
      if (b.state === 'gone') return;
      b.flap += dt * b.rate * (b.state === 'burst' ? 1.5 : 1);
      if (b.state === 'burst') {
        b.vy += 260 * dt;
        if (b.t > 0.26) enter(b, b.band ? 'loop' : 'away');
      } else if (b.state === 'away') {
        steer(b, b.x + b.dir * W, -200, 660 * speed, 1500 * speed, dt, false);
        if (b.y < -70 || b.x < -70 || b.x > W + 70) b.state = 'gone';
      } else if (b.state === 'loop') {
        const p = b.way[b.wi];
        const d = steer(b, p.x, p.y, 470 * speed, 1150 * speed, dt, false);
        if (d < 64 || b.t > 1.25) { b.wi += 1; b.t = 0; if (b.wi >= b.way.length) enter(b, 'home'); }
      } else {
        // 'in' and 'home': come down from above the spot, slow, and land.
        const far = Math.hypot(b.hx - b.x, ledgeY - b.y) > 70;
        const d = steer(b, b.hx, far ? ledgeY - 44 : ledgeY, 500 * speed, 1300 * speed, dt, true);
        if (!far && d < 4) {
          b.x = b.hx; b.y = ledgeY; b.vx = 0; b.vy = 0;
          b.state = 'sit'; b.squash = 1; b.face = roomy ? b.homeFace : 1; b.idleAt = rand(1, 5);
          return;
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y > ledgeY) { b.y = ledgeY; b.vy = Math.min(b.vy, 0); }
      if (Math.abs(b.vx) > 20) b.face = Math.sign(b.vx);
    }

    function drawSitting(b: Bird, now: number) {
      const s = scale;
      const sq = b.squash * 0.14;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.scale(s * b.face * (1 + sq), s * (1 - sq));
      ctx.strokeStyle = INK; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-6, -14); ctx.lineTo(-6, -1.5); ctx.lineTo(-1, -1.5);
      ctx.moveTo(8, -14); ctx.lineTo(8, -1.5); ctx.lineTo(13, -1.5);
      ctx.stroke();
      if (b.band) { ctx.fillStyle = BAND; ctx.fillRect(2, -11, 12, 7.5); }
      const peck = Math.sin(Math.min(1, b.peck) * Math.PI);
      ctx.translate(0, -16); ctx.rotate(peck * 0.62); ctx.translate(0, 16);
      const bob = Math.sin(now * 2.1 + b.phase) * 1.2;
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.moveTo(-24, -40); ctx.lineTo(-56, -21); ctx.lineTo(-22, -19); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, -31, 30, 20, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(10, -44); ctx.lineTo(14, -58 + bob); ctx.lineTo(32, -56 + bob); ctx.lineTo(28, -36); ctx.fill();
      ctx.fillStyle = SLATE;
      ctx.beginPath(); ctx.ellipse(-5, -29, 18, 10, 0.12, 0, 7); ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(22, -57 + bob, 12, 0, 7); ctx.fill();
      ctx.fillStyle = BEAK;
      ctx.beginPath(); ctx.moveTo(32, -61 + bob); ctx.lineTo(46, -56 + bob); ctx.lineTo(32, -52 + bob); ctx.fill();
      ctx.fillStyle = LIGHT;
      ctx.beginPath(); ctx.arc(25, -59 + bob, 3.2, 0, 7); ctx.fill();
      ctx.restore();
    }

    function drawFlying(b: Bird) {
      const s = scale;
      const beat = Math.sin(b.flap);
      const tilt = clamp(Math.atan2(b.vy, Math.abs(b.vx) + 60) * 0.55, -0.6, 0.5);
      ctx.save();
      ctx.translate(b.x, b.y - 30 * s);
      ctx.scale(s * b.face, s);
      ctx.rotate(tilt);
      // far wing
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.moveTo(-8, -6); ctx.lineTo(8 - beat * 6, -6 - Math.sin(b.flap - 0.5) * 44); ctx.lineTo(20, -4); ctx.fill();
      // tucked leg, with the band if it has one
      ctx.strokeStyle = INK; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-4, 10); ctx.lineTo(-14, 20); ctx.stroke();
      if (b.band) {
        ctx.save(); ctx.translate(-9, 15); ctx.rotate(-0.78); ctx.fillStyle = BAND; ctx.fillRect(-6, -4.5, 12, 9); ctx.restore();
      }
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.moveTo(-22, -7); ctx.lineTo(-58, -2 + beat * 3); ctx.lineTo(-24, 9); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, 0, 31, 15, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(30, -8, 11, 0, 7); ctx.fill();
      ctx.fillStyle = BEAK;
      ctx.beginPath(); ctx.moveTo(40, -11); ctx.lineTo(53, -6); ctx.lineTo(40, -3); ctx.fill();
      ctx.fillStyle = LIGHT;
      ctx.beginPath(); ctx.arc(33, -10, 3, 0, 7); ctx.fill();
      // near wing
      ctx.fillStyle = SLATE;
      ctx.beginPath(); ctx.moveTo(-14, -4); ctx.lineTo(2 - beat * 8, -4 - beat * 50); ctx.lineTo(18, -2); ctx.fill();
      ctx.restore();
    }

    function draw(now: number) {
      ctx.clearRect(0, 0, W, H);
      for (const b of birds) if (b.state === 'sit' || (b.pending === 'burst')) drawSitting(b, now);
      for (const b of leaving) drawFlying(b);
      for (const b of birds) if (!b.pending && FLYING.includes(b.state)) drawFlying(b);
    }

    function watch() {
      // Roost's eyes follow the flock while it is in the air.
      let n = 0, cx = 0, cy = 0;
      for (const b of birds) if (!b.pending && FLYING.includes(b.state)) { n += 1; cx += b.x; cy += b.y; }
      const tx = n ? clamp(((cx / n - roostAt.x) / W) * 16, -5, 5) : 0;
      const ty = n ? clamp(((cy / n - roostAt.y) / H) * 14, -4, 4) : 1;
      if (Math.abs(tx - eye.x) + Math.abs(ty - eye.y) < 0.05) return;
      eye = { x: eye.x + (tx - eye.x) * 0.2, y: eye.y + (ty - eye.y) * 0.2 };
      pupils.current?.setAttribute('transform', `translate(${eye.x.toFixed(2)} ${eye.y.toFixed(2)})`);
    }

    function setRoost(mood: string, ms: number) {
      const el = roost.current;
      if (!el) return;
      el.setAttribute('data-mood', mood);
      timers.push(window.setTimeout(() => { if (el.getAttribute('data-mood') === mood) el.removeAttribute('data-mood'); }, ms));
    }

    function frame(ms: number) {
      raf = 0;
      const now = ms / 1000;
      const dt = Math.min(0.034, last ? now - last : 0.016);
      last = now;
      for (const b of birds) step(b, dt);
      for (const b of leaving) step(b, dt);
      if (leaving.length) leaving = leaving.filter((b) => b.state !== 'gone');
      if (shooing && !birds.some((b) => b.pending || ['burst', 'loop', 'home', 'in'].includes(b.state))) {
        shooing = false;
        setRoost('wave', 1500);
        settle.current?.(birds.filter((b) => b.state === 'sit').length);
      }
      draw(now);
      watch();
      wake();
    }
    function wake() {
      if (!raf && seen && !still()) raf = requestAnimationFrame(frame);
      else if (still()) draw(0);
    }

    engine.current = { setFlock, shoo };
    const ro = new ResizeObserver(size);
    ro.observe(box);
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; wake(); });
    io.observe(box);
    size();
    wake();
    return () => {
      ro.disconnect(); io.disconnect(); cancelAnimationFrame(raf);
      timers.forEach((t) => clearTimeout(t));
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    engine.current?.setFlock(flags, !!bandLate);
  }, [flockKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="sky" ref={sky}>
      <span className="cloud c1" aria-hidden="true" />
      <span className="cloud c2" aria-hidden="true" />
      <span className="cloud c3" aria-hidden="true" />
      <svg className="far" viewBox="0 0 1280 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <g fill="#AFCDE1">
          <rect x="0" y="120" width="120" height="140" /><rect x="150" y="70" width="90" height="190" />
          <rect x="270" y="140" width="150" height="120" /><rect x="450" y="96" width="70" height="164" />
          <rect x="560" y="150" width="170" height="110" /><rect x="770" y="60" width="96" height="200" />
          <rect x="900" y="130" width="140" height="130" /><rect x="1080" y="90" width="80" height="170" />
          <rect x="1180" y="146" width="100" height="114" />
          <path d="M172 70 v-26 h8 v-10 h30 v10 h8 v26z M790 60 v-22 h56 v22z M812 38 l16 -18 l16 18z" />
        </g>
        <g fill="#9BBDD4">
          <rect x="40" y="170" width="170" height="90" /><rect x="230" y="196" width="110" height="64" />
          <rect x="380" y="160" width="130" height="100" /><rect x="540" y="204" width="200" height="56" />
          <rect x="700" y="176" width="150" height="84" /><rect x="880" y="200" width="120" height="60" />
          <rect x="1030" y="166" width="180" height="94" /><rect x="1220" y="190" width="60" height="70" />
          {/* water towers */}
          <path d="M92 170 v-18 h-6 l4 -30 h44 l4 30 h-6 v18 h-5 v-18 h-26 v18z M88 122 l24 -16 l24 16z" />
          <path d="M420 160 v-16 h-5 l3 -26 h38 l3 26 h-5 v16 h-4 v-16 h-22 v16z M417 118 l20 -14 l20 14z" />
          <path d="M1090 166 v-18 h-6 l4 -30 h44 l4 30 h-6 v18 h-5 v-18 h-26 v18z M1086 118 l24 -16 l24 16z" />
          <path d="M748 176 v-40 h4 v40z M740 144 h20 v3 h-20z M743 152 h14 v3 h-14z" />
        </g>
      </svg>
      {children}
      <div className="coop" aria-hidden="true">
        <svg className="roost" ref={roost} viewBox="44 30 176 208">
          <polygon points="96,190 144,190 134,222 106,222" fill="#41576A" />
          <path d="M106 206 V228 M106 228 L96 234 M106 228 L116 234" fill="none" stroke="#14222E" strokeWidth="5" strokeLinecap="round" />
          <path d="M136 206 V228 M136 228 L126 234 M136 228 L146 234" fill="none" stroke="#14222E" strokeWidth="5" strokeLinecap="round" />
          <rect x="130" y="214" width="12" height="9" rx="2" fill="#B02A06" />
          <g className="limb"><ellipse cx="192" cy="108" rx="15" ry="42" transform="rotate(38 192 108)" fill="#41576A" /></g>
          <ellipse cx="120" cy="150" rx="56" ry="62" fill="#14222E" />
          <ellipse cx="120" cy="168" rx="34" ry="38" fill="#41576A" />
          <ellipse cx="64" cy="156" rx="16" ry="42" transform="rotate(10 64 156)" fill="#41576A" />
          <circle cx="120" cy="74" r="38" fill="#14222E" />
          <ellipse cx="120" cy="108" rx="34" ry="9" fill="#7FA3BD" />
          <g className="eyes">
            <circle cx="104" cy="68" r="11" fill="#F2F8FC" /><circle cx="136" cy="68" r="11" fill="#F2F8FC" />
            <g ref={pupils}><circle cx="106" cy="69" r="5" fill="#14222E" /><circle cx="138" cy="69" r="5" fill="#14222E" /></g>
          </g>
          <g className="mouth">
            <ellipse cx="120" cy="82" rx="9" ry="4" fill="#F2F8FC" />
            <polygon className="jaw" points="112,84 128,84 120,99" fill="#7FA3BD" />
          </g>
        </svg>
        <svg className="hutch" viewBox="0 0 140 84">
          <path d="M14 30 V84 M126 30 V84" stroke="#14222E" strokeWidth="6" />
          <rect x="8" y="14" width="124" height="52" fill="#41576A" />
          <rect x="18" y="24" width="62" height="34" fill="#1F3344" />
          <path d="M28 24 V58 M38 24 V58 M48 24 V58 M58 24 V58 M68 24 V58 M18 35 H80 M18 47 H80" stroke="#7FA3BD" strokeWidth="1.5" />
          <rect x="90" y="30" width="32" height="28" rx="14" fill="#14222E" />
          <rect x="84" y="58" width="44" height="5" fill="#14222E" />
          <polygon points="0,16 140,6 140,0 0,8" fill="#14222E" />
        </svg>
      </div>
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
});
