// Canvas scenes of the UPSC themes. Each takes (canvas, model) and returns stop().
// They pause when off screen or in a hidden tab, and stand still when the
// visitor asked the system for reduced motion.
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Sizes the canvas, tracks the pointer and runs the loop.
 * scene: { size(w, h), step(dt, pointer), draw(ctx, w, h, t), down?(p), up?(p) }
 */
function stage(canvas, scene, { settle = 0 } = {}) {
  const ctx = canvas.getContext('2d');
  const still = calm();
  const p = { x: 0, y: 0, vx: 0, vy: 0, on: false, down: false };
  let w = 0; let h = 0; let raf = 0; let last = 0; let t = 0; let seen = true; let dead = false;
  const paint = () => { if (w && h) scene.draw(ctx, w, h, t); };
  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height || (Math.abs(r.width - w) < 1 && Math.abs(r.height - h) < 1)) return;
    w = r.width; h = r.height;
    const k = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    scene.size(w, h);
    if (still) for (let i = 0; i < settle; i++) scene.step(1 / 60, p);
    paint();
  }
  function frame(ms) {
    raf = 0;
    if (dead || !seen || document.hidden) return;
    const dt = Math.min(0.034, (ms - (last || ms)) / 1000);
    last = ms; t += dt;
    if (w && h) { scene.step(dt, p); paint(); }
    p.vx *= 0.8; p.vy *= 0.8;
    raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (!raf && !dead && !still && seen && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left; const y = e.clientY - r.top;
    if (p.on) { p.vx = x - p.x; p.vy = y - p.y; }
    p.x = x; p.y = y; p.on = true;
  };
  const nudge = () => { if (still) { for (let i = 0; i < 90; i++) scene.step(1 / 60, p); paint(); } };
  const handlers = {
    pointermove: at,
    pointerdown: (e) => { at(e); p.vx = 0; p.vy = 0; p.down = true; scene.down?.(p); try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } },
    pointerup: (e) => { p.down = false; scene.up?.(p); if (e.pointerType !== 'mouse') p.on = false; nudge(); },
    pointercancel: () => { p.down = false; p.on = false; scene.up?.(p); },
    pointerleave: () => { if (!p.down) p.on = false; },
  };
  Object.entries(handlers).forEach(([k, f]) => canvas.addEventListener(k, f));
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }); io.observe(canvas);
  document.addEventListener('visibilitychange', wake);
  resize(); wake();
  return () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', wake); };
}

// ── stars that spell the countdown ───────────────────────────────────────────
export function stars(canvas, m, { words, onWord }) {
  const N = innerWidth < 700 ? 1000 : 2000;
  const pts = Array.from({ length: N }, () => ({ x: Math.random(), y: Math.random(), vx: 0, vy: 0, tx: 0, ty: 0, r: 0.7 + Math.random() ** 3 * 1.9, ph: Math.random() * TAU, warm: Math.random() < 0.16 }));
  let sky = []; let W = 0; let H = 0; let k = 0; let started = false;
  function aim() {
    const c = document.createElement('canvas'); c.width = Math.round(W); c.height = Math.round(H);
    const g = c.getContext('2d', { willReadFrequently: true });
    const text = String(words[k].big);
    let s = H * 0.92;
    const font = () => `700 ${s}px Inter, "Noto Sans Devanagari", sans-serif`;
    g.font = font(); s *= Math.min(1, (W * 0.88) / g.measureText(text).width); g.font = font();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W / 2, H * 0.52);
    const d = g.getImageData(0, 0, c.width, c.height).data; const spots = [];
    const gap = W < 600 ? 2 : 3;
    for (let y = 0; y < c.height; y += gap) for (let x = 0; x < c.width; x += gap) if (d[(y * c.width + x) * 4 + 3] > 128) spots.push([x, y]);
    if (!spots.length) return;
    pts.forEach((p) => { const [x, y] = spots[Math.floor(Math.random() * spots.length)]; p.tx = x + Math.random() * gap; p.ty = y + Math.random() * gap; });
    onWord?.(words[k]);
  }
  let sx = 0; let sy = 0;
  return stage(canvas, {
    size(w, h) {
      W = w; H = h;
      if (!started) { pts.forEach((p) => { p.x *= w; p.y *= h; }); started = true; }
      sky = Array.from({ length: Math.round(w * h / 5200) }, () => [Math.random() * w, Math.random() * h, 0.4 + Math.random() * 0.8, Math.random() * TAU]);
      aim();
    },
    down(p) { sx = p.x; sy = p.y; },
    up(p) {
      if (Math.hypot(p.x - sx, p.y - sy) > 12) return; // that was a swipe
      k = (k + 1) % words.length;
      pts.forEach((q) => { const a = Math.random() * TAU; const f = 200 + Math.random() * 500; q.vx += Math.cos(a) * f; q.vy += Math.sin(a) * f; });
      aim();
    },
    step(dt, p) {
      const damp = Math.exp(-4.2 * dt);
      for (const q of pts) {
        q.vx += (q.tx - q.x) * 16 * dt; q.vy += (q.ty - q.y) * 16 * dt;
        if (p.on) {
          const dx = q.x - p.x; const dy = q.y - p.y; const d = Math.hypot(dx, dy) || 1;
          if (d < 90) { const f = (1 - d / 90) * 4200 * dt; q.vx += dx / d * f; q.vy += dy / d * f; }
        }
        q.vx *= damp; q.vy *= damp; q.x += q.vx * dt; q.y += q.vy * dt;
      }
    },
    draw(g, w, h, t) {
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#8fa3d8';
      for (const [x, y, r, ph] of sky) { g.globalAlpha = 0.25 + 0.25 * Math.sin(t * 0.9 + ph); g.fillRect(x, y, r, r); }
      for (const q of pts) {
        g.globalAlpha = 0.72 + 0.28 * Math.sin(t * 2 + q.ph);
        g.fillStyle = q.warm ? '#ffd58a' : '#eef2ff';
        g.beginPath(); g.arc(q.x, q.y, q.r, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
    },
  }, { settle: 240 });
}

// ── hourglass with falling sand ──────────────────────────────────────────────
export function sand(canvas, m) {
  const C = 108; const R = 172; const mid = R / 2; // grid
  const EMPTY = 0; const WALL = 255;
  const cell = new Uint8Array(C * R); const half = [];
  for (let y = 0; y < R; y++) {
    const v = Math.abs(y - mid + 0.5) / mid; // 0 at the neck, 1 at the ends
    half[y] = y < 5 || y >= R - 5 ? 0 : 1.6 + (C / 2 - 6) * clamp(1.12 * (1 - (1 - v) ** 1.9) - 0.03, 0, 1) ** 1.15;
    for (let x = 0; x < C; x++) cell[y * C + x] = Math.abs(x - C / 2 + 0.5) < half[y] ? EMPTY : WALL;
  }
  const room = (a, b) => { let n = 0; for (let y = a; y < b; y++) for (let x = 0; x < C; x++) n += cell[y * C + x] === EMPTY; return n; };
  const shade = () => 1 + Math.floor(Math.random() * 6);
  const left = m.span ? m.days / m.span : 0;
  const total = Math.floor(room(5, mid) * 0.82);
  function fill(from, to, n) { for (let y = from; n > 0 && y >= to; y--) { const xs = []; for (let x = 0; x < C; x++) if (cell[y * C + x] === EMPTY) xs.push(x); if (xs.length > n) xs.sort((a, b) => Math.abs(a - C / 2) - Math.abs(b - C / 2)); for (const x of xs) { if (n-- <= 0) break; cell[y * C + x] = shade(); } } }
  fill(mid - 1, 5, Math.max(m.kind === 'count' ? 14 : 0, Math.round(total * left)));
  fill(R - 6, mid, Math.round(total * (1 - left)));
  const img = document.createElement('canvas'); img.width = C; img.height = R;
  const ig = img.getContext('2d'); const px = ig.createImageData(C, R);
  const pal = [[242, 178, 74], [250, 194, 96], [232, 163, 58], [255, 210, 124], [222, 150, 50], [246, 186, 84]];
  let acc = 0; let gate = 0; let box = { x: 0, y: 0, s: 1 }; let flip = false;
  function tick() {
    gate += 1; flip = !flip;
    for (let y = R - 2; y >= 0; y--) for (let i = 0; i < C; i++) {
      const x = flip ? i : C - 1 - i; const a = y * C + x; const v = cell[a];
      if (v === EMPTY || v === WALL) continue;
      if (y === mid - 1 && Math.random() > 0.12) continue; // the neck lets grains through slowly
      const s = Math.random() < 0.5 ? 1 : -1;
      const b = [a + C, a + C + s, a + C - s].find((j) => cell[j] === EMPTY);
      if (b !== undefined) { cell[b] = v; cell[a] = EMPTY; }
    }
    // The glass shows days, not seconds: a grain that ran down goes back on top.
    if (m.kind === 'count' && gate % 7 === 0) {
      let up = 0; for (let a = 0; a < mid * C; a++) up += cell[a] > 0 && cell[a] < WALL;
      if (up < Math.max(14, Math.round(total * left))) {
        find: for (let y = mid + 24; y < R; y++) for (let x = 0; x < C; x++) {
          const a = y * C + x;
          if (cell[a] > 0 && cell[a] < WALL && cell[a + C] !== EMPTY) {
            const X = Math.floor(C / 2 + (Math.random() - 0.5) * C * 0.6);
            for (let Y = 6; Y < mid; Y++) if (cell[Y * C + X] === EMPTY) { cell[Y * C + X] = cell[a]; cell[a] = EMPTY; break; }
            break find;
          }
        }
      }
    }
  }
  function stir(cx, cy, r) {
    for (let y = Math.max(5, cy - r | 0); y < Math.min(R - 5, cy + r); y++) for (let x = Math.max(0, cx - r | 0); x < Math.min(C, cx + r); x++) {
      const a = y * C + x;
      if (cell[a] === EMPTY || cell[a] === WALL || Math.hypot(x - cx, y - cy) > r) continue;
      const X = Math.round(x + (Math.random() - 0.5) * r * 2.6); const Y = Math.round(y - Math.random() * r * 2.4);
      // stay in the same half of the glass
      if (X < 0 || X >= C || (y < mid ? Y < 5 : Y < mid + 1)) continue;
      const b = Y * C + X; if (cell[b] === EMPTY) { cell[b] = cell[a]; cell[a] = EMPTY; }
    }
  }
  return stage(canvas, {
    size(w, h) { const s = Math.min(w / C, h / (R + 14)); box = { s, x: (w - C * s) / 2, y: (h - R * s) / 2 }; },
    step(dt, p) {
      acc += dt; let n = 0;
      while (acc > 1 / 75 && n++ < 3) { acc -= 1 / 75; tick(); }
      if (n >= 3) acc = 0;
      if (p.on && (p.down || Math.hypot(p.vx, p.vy) > 1.5)) stir((p.x - box.x) / box.s, (p.y - box.y) / box.s, p.down ? 11 : 6);
    },
    draw(g, w, h) {
      const { s, x: ox, y: oy } = box;
      for (let a = 0; a < C * R; a++) { const v = cell[a]; const on = v > 0 && v < WALL; const c = on ? pal[v - 1] : pal[0]; px.data[a * 4] = c[0]; px.data[a * 4 + 1] = c[1]; px.data[a * 4 + 2] = c[2]; px.data[a * 4 + 3] = on ? 255 : 0; }
      ig.putImageData(px, 0, 0);
      g.clearRect(0, 0, w, h);
      const path = (o) => { g.beginPath(); for (let y = 5; y < R - 5; y++) g.lineTo(ox + (C / 2 - half[y] - o) * s, oy + y * s); for (let y = R - 6; y >= 5; y--) g.lineTo(ox + (C / 2 + half[y] + o) * s, oy + y * s); g.closePath(); };
      path(1.2); g.fillStyle = 'rgba(255,255,255,.08)'; g.fill();
      g.imageSmoothingEnabled = false; g.drawImage(img, ox, oy, C * s, R * s);
      path(1.2); g.lineWidth = Math.max(2, s * 1.1); g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,255,255,.75)'; g.stroke();
      g.lineCap = 'round'; g.lineWidth = s * 2; g.strokeStyle = 'rgba(255,255,255,.28)';
      g.beginPath(); for (let y = 16; y < 46; y++) g.lineTo(ox + (C / 2 - half[y] + 6) * s, oy + y * s); g.stroke();
      g.fillStyle = '#e7b562';
      for (const y of [-3, R - 6]) { g.beginPath(); g.roundRect(ox + 1 * s, oy + y * s, (C - 2) * s, 9 * s, 3 * s); g.fill(); }
    },
  }, { settle: 200 });
}

// ── one ball for each day left ───────────────────────────────────────────────
export function balls(canvas, m) {
  const n = m.kind === 'count' ? Math.min(400, m.days) : m.kind === 'dday' ? 1 : 60; // no exam ahead: only white ones
  let list = null; let W = 0; let H = 0; let r = 10; let held = null;
  const make = () => {
    r = clamp(Math.sqrt(W * H * (W < 700 ? 0.40 : 0.30) / (n * Math.PI)), 5, m.kind === 'dday' ? 90 : 34);
    list = Array.from({ length: n }, (_, i) => { const R = i === n - 1 ? r * 1.5 : r * (0.88 + ((i * 7) % 5) * 0.05); const last = i === n - 1 && m.kind !== 'rest'; return { x: R + Math.random() * (W - 2 * R), y: calm() ? H - Math.random() * H * 0.5 : -Math.random() * H * 1.4 - R, vx: 0, vy: 0, r: R, last }; });
  };
  const grid = new Map();
  return stage(canvas, {
    size(w, h) { const first = !list; const ow = W; W = w; H = h; if (first || Math.abs(ow - w) > 40) make(); },
    down(p) {
      held = null; let best = r * 2.2;
      for (const b of list) { const d = Math.hypot(b.x - p.x, b.y - p.y) - b.r; if (d < best) { best = d; held = b; } }
    },
    up(p) { if (held) { held.vx = p.vx * 45; held.vy = p.vy * 45; } held = null; },
    step(dt, p) {
      const sub = 3; const h = dt / sub; if (!h) return;
      const S = r * 3.2; // largest ball is 1.5 r, so neighbours are one cell away
      for (let k = 0; k < sub; k++) {
        for (const b of list) {
          b.vy += 1500 * h; b.px = b.x; b.py = b.y;
          if (b === held) { b.vx = (p.x - b.x) * 22; b.vy = (p.y - b.y) * 22; }
          else if (p.on && !p.down) { const dx = b.x - p.x; const dy = b.y - p.y; const d = Math.hypot(dx, dy) || 1; if (d < 70) { b.vx += dx / d * 5200 * h; b.vy += dy / d * 5200 * h; } }
          b.x += b.vx * h; b.y += b.vy * h;
        }
        for (let it = 0; it < 2; it++) {
          grid.clear();
          for (const b of list) { const key = Math.floor(b.x / S) * 4096 + Math.floor(b.y / S); const c = grid.get(key); if (c) c.push(b); else grid.set(key, [b]); }
          for (const b of list) {
            const cx = Math.floor(b.x / S); const cy = Math.floor(b.y / S);
            for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get((cx + i) * 4096 + cy + j) || []) {
              if (o === b || o.r + o.x * 1e-7 < b.r + b.x * 1e-7) continue; // each pair once
              const dx = o.x - b.x; const dy = o.y - b.y; const d = Math.hypot(dx, dy) || 0.01; const over = b.r + o.r - d;
              if (over <= 0) continue;
              const wb = b === held ? 0 : o === held ? 1 : 0.5;
              b.x -= dx / d * over * wb; b.y -= dy / d * over * wb; o.x += dx / d * over * (1 - wb); o.y += dy / d * over * (1 - wb);
            }
            b.x = clamp(b.x, b.r, W - b.r); if (b.y > H - b.r) b.y = H - b.r;
          }
        }
        for (const b of list) { b.vx = clamp((b.x - b.px) / h, -2600, 2600) * 0.996; b.vy = clamp((b.y - b.py) / h, -2600, 2600) * 0.996; if (Math.abs(b.vx) + Math.abs(b.vy) < 14) { b.vx *= 0.8; b.vy *= 0.8; } }
      }
    },
    draw(g, w, h) {
      g.clearRect(0, 0, w, h);
      for (const b of list) {
        g.fillStyle = b.last ? '#ff5a1f' : '#fff';
        g.beginPath(); g.arc(b.x, b.y, b.r - 0.8, 0, TAU); g.fill();
        if (b.last && b.r > 11) { g.fillStyle = '#fff'; g.font = `italic 600 ${b.r * (m.kind === 'dday' ? 0.62 : 0.6)}px Newsreader, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('D-Day', b.x, b.y + b.r * 0.04); }
      }
    },
  }, { settle: 400 });
}

// ── corridor of arches, one for each week ────────────────────────────────────
export function doors(canvas, m) {
  const n = m.kind === 'count' ? clamp(m.weeks, 1, 56) : 1;
  const far = [255, 236, 205]; const near = [150, 44, 62];
  const mix = (t) => `rgb(${far.map((v, i) => Math.round(v + (near[i] - v) * t)).join()})`;
  let walk = 0; let speed = 0; let lx = 0; let ly = 0; let last = 0;
  return stage(canvas, {
    size() {},
    down(p) { last = p.y; },
    step(dt, p) {
      if (p.down) { speed += (last - p.y) * -0.01 + dt * 2.2; last = p.y; }
      speed += (0.1 - speed) * Math.min(1, dt * 2);
      walk = (walk + clamp(speed, -3, 3) * dt + 1) % 1; // each door passed is followed by the next; the count stays true
      const c = canvas.getBoundingClientRect();
      lx += ((p.on ? (p.x / c.width - 0.5) : 0) - lx) * Math.min(1, dt * 4); ly += ((p.on ? (p.y / c.height - 0.5) : 0) - ly) * Math.min(1, dt * 4);
    },
    draw(g, w, h) {
      const cx = w / 2; const cy = h * 0.6; const D = 0.24;
      const arch = (s, ox, oy) => {
        const a = w * 0.6 * s; const top = h * 0.86 * s; const base = h * 0.5 * s; const x = cx + ox; const y = cy + oy;
        const r = Math.min(a, top * 0.62);
        g.moveTo(x - a, y + base); g.lineTo(x - a, y - top + r);
        g.bezierCurveTo(x - a, y - top + r * 0.42, x - a * 0.42, y - top + r * 0.2, x, y - top - r * 0.1);
        g.bezierCurveTo(x + a * 0.42, y - top + r * 0.2, x + a, y - top + r * 0.42, x + a, y - top + r);
        g.lineTo(x + a, y + base); g.closePath();
      };
      g.fillStyle = mix(0); g.fillRect(0, 0, w, h);
      const sun = g.createRadialGradient(cx - lx * 20, cy, 2, cx - lx * 20, cy, w * 0.42); sun.addColorStop(0, '#fffdf4'); sun.addColorStop(1, 'rgba(255,246,222,0)'); g.fillStyle = sun; g.fillRect(0, 0, w, h);
      for (let i = n; i >= 0; i--) {
        const z = i + 0.4 - walk; if (z < 0.05) continue;
        const s = 1 / (1 + z * D * 1.9); const f = z / (n + 1);
        const ox = -lx * w * 0.32 * (1 - s) * -1; const oy = -ly * h * 0.16 * (1 - s) * -1;
        const fade = i === n ? walk : 1;
        g.globalAlpha = fade;
        g.fillStyle = mix((1 - f) ** 1.35);
        g.beginPath(); g.rect(-4, -4, w + 8, h + 8); arch(s, ox, oy); g.fill('evenodd');
        g.strokeStyle = 'rgba(255,240,220,.6)'; g.lineWidth = Math.max(0.6, 5 * s); g.beginPath(); arch(s * 1.035, ox, oy); g.stroke();
        g.globalAlpha = 1;
      }
    },
  });
}

// ── flame ────────────────────────────────────────────────────────────────────
export function flame(canvas, m, { isLit, onTap }) {
  let lean = 0; let vel = 0; let lit = isLit() ? 1 : 0; let sparks = []; let sx = 0; let sy = 0;
  return stage(canvas, {
    size() {},
    down(p) { sx = p.x; sy = p.y; },
    up(p) { if (Math.hypot(p.x - sx, p.y - sy) < 12) onTap(); },
    step(dt, p) {
      const c = canvas.getBoundingClientRect(); const fx = c.width / 2; const fy = c.height * 0.45;
      let push = 0;
      if (p.on) { const dx = fx - p.x; const d = Math.hypot(dx, fy - p.y); push = clamp(p.vx * 0.05, -1, 1) + (d < 150 ? Math.sign(dx || 1) * (1 - d / 150) * 0.9 : 0); }
      vel += ((push - lean) * 60 - vel * 7) * dt; lean += vel * dt;
      const was = lit; lit += ((isLit() ? 1 : 0) - lit) * Math.min(1, dt * 5);
      if (isLit() && was < 0.25 && sparks.length < 20) for (let i = 0; i < 5; i++) sparks.push({ x: 0, y: 0, vx: (Math.random() - 0.5) * 120, vy: -60 - Math.random() * 160, a: 1 });
      if (isLit() && Math.random() < dt * 1.6) sparks.push({ x: (Math.random() - 0.5) * 20, y: -60, vx: lean * 60 + (Math.random() - 0.5) * 30, vy: -50 - Math.random() * 50, a: 1 });
      sparks = sparks.filter((s) => { s.x += s.vx * dt; s.y += s.vy * dt; s.a -= dt * 0.7; return s.a > 0; });
    },
    draw(g, w, h, t) {
      g.clearRect(0, 0, w, h);
      const x = w / 2; const base = h * 0.66; const H = Math.min(h * 0.5, 230) * (0.96 + 0.04 * Math.sin(t * 9) * Math.sin(t * 5.3));
      if (lit > 0.02) {
        const glow = g.createRadialGradient(x, base - H * 0.4, 4, x, base - H * 0.4, Math.min(w, h * 1.3) * 0.5);
        glow.addColorStop(0, `rgba(255,176,66,${0.6 * lit})`); glow.addColorStop(0.35, `rgba(240,110,40,${0.22 * lit})`); glow.addColorStop(1, 'rgba(240,110,40,0)');
        g.fillStyle = glow; g.fillRect(0, 0, w, h);
      }
      const drop = (k, col) => {
        const hh = H * k * lit; const ww = H * 0.2 * k * (0.4 + 0.6 * lit); const tx = x + lean * hh * 0.75 + Math.sin(t * 6.5) * 4 * k;
        g.fillStyle = col; g.beginPath(); g.moveTo(tx, base - hh);
        g.bezierCurveTo(x + ww * 0.5 + lean * hh * 0.3, base - hh * 0.62, x + ww * 1.25, base - hh * 0.32, x + ww * 0.7, base - 2);
        g.quadraticCurveTo(x, base + ww * 0.6, x - ww * 0.7, base - 2);
        g.bezierCurveTo(x - ww * 1.25, base - hh * 0.32, x - ww * 0.5 + lean * hh * 0.3, base - hh * 0.62, tx, base - hh); g.fill();
      };
      const b = Math.min(w * 0.34, 150);
      g.fillStyle = '#5e2616'; g.beginPath(); g.ellipse(x, base + 6, b, b * 0.17, 0, 0, TAU); g.fill();
      g.fillStyle = '#e8b15a'; g.beginPath(); g.ellipse(x, base + 8, b * 0.86, b * 0.115, 0, 0, TAU); g.fill();
      g.strokeStyle = '#fff1d2'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(x + 24, base + 9); g.quadraticCurveTo(x + 4, base + 9, x, base - 7); g.stroke();
      if (lit > 0.02) { drop(1, '#ff7a1a'); drop(0.74, '#ffb52e'); drop(0.44, '#fff2c4'); }
      g.fillStyle = '#b4532a'; g.beginPath(); g.moveTo(x - b, base + 6); g.bezierCurveTo(x - b * 0.86, base + b * 0.5, x - b * 0.34, base + b * 0.62, x, base + b * 0.62); g.bezierCurveTo(x + b * 0.34, base + b * 0.62, x + b * 0.86, base + b * 0.5, x + b, base + 6); g.quadraticCurveTo(x, base + b * 0.36, x - b, base + 6); g.fill();
      g.strokeStyle = '#f0c27a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x - b * 0.86, base + b * 0.22); g.quadraticCurveTo(x, base + b * 0.54, x + b * 0.86, base + b * 0.22); g.stroke();
      for (const s of sparks) { g.globalAlpha = s.a; g.fillStyle = '#ffc861'; g.beginPath(); g.arc(x + s.x, base - H * 0.4 + s.y, 1.8, 0, TAU); g.fill(); }
      g.globalAlpha = 1;
    },
  }, { settle: 60 });
}

// ── newspaper photo in halftone: the empty chair with the student's name ─────
export function pressPhoto(c, name) {
  const W = 1000; const H = 780; c.width = W; c.height = H;
  const o = document.createElement('canvas'); o.width = W; o.height = H; const q = o.getContext('2d');
  const R = (x, y, w, h, f) => { q.fillStyle = f; q.fillRect(x, y, w, h); };
  const P = (f, k) => { q.fillStyle = f; q.beginPath(); k(); q.fill(); };
  R(0, 0, W, H, '#9a9a9a'); R(60, 60, 250, 400, '#4a4a4a'); R(76, 76, 218, 368, '#fff'); R(180, 76, 10, 368, '#4a4a4a'); R(76, 240, 218, 10, '#4a4a4a');
  R(720, 90, 200, 150, '#3a3a3a'); R(736, 106, 168, 118, '#dcdcdc'); P('#777', () => { [[736, 224], [790, 150], [830, 195], [862, 165], [904, 224]].forEach(([x, y]) => q.lineTo(x, y)); });
  R(0, 470, W, 60, '#6f6f6f');
  P('#1c1c1c', () => q.roundRect(350, 130, 300, 440, [90, 90, 10, 10])); P('#565656', () => q.roundRect(380, 160, 240, 400, [66, 66, 0, 0]));
  q.strokeStyle = '#2e2e2e'; q.lineWidth = 7; for (const x of [440, 500, 560]) { q.beginPath(); q.moveTo(x, 170); q.lineTo(x, 560); q.stroke(); }
  R(300, 400, 60, 26, '#1c1c1c'); R(640, 400, 60, 26, '#1c1c1c'); R(312, 420, 24, 150, '#1c1c1c'); R(664, 420, 24, 150, '#1c1c1c');
  R(0, 545, W, 40, '#e4e4e4'); R(0, 585, W, 200, '#2b2b2b'); R(60, 625, 880, 160, '#444');
  P('#111', () => { [[320, 545], [340, 455], [660, 455], [680, 545]].forEach(([x, y]) => q.lineTo(x, y)); }); R(352, 466, 296, 68, '#fff');
  R(110, 515, 150, 30, '#333'); R(124, 490, 140, 25, '#eee'); R(116, 464, 150, 26, '#555');
  R(790, 440, 8, 105, '#222'); P('#fff', () => { [[798, 440], [880, 452], [798, 500]].forEach(([x, y]) => q.lineTo(x, y)); });
  const d = q.getImageData(0, 0, W, H).data; const x = c.getContext('2d'); const st = 6.5; x.fillStyle = '#161514';
  for (let v = -90; v < 190; v++) for (let u = -60; u < 220; u++) {
    const X = u * st * 0.94 + v * st * 0.34; const Y = v * st * 0.94 - u * st * 0.34 + 120;
    if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const l = d[((Y | 0) * W + (X | 0)) * 4] / 255; x.beginPath(); x.arc(X, Y, Math.sqrt(1 - l) * st * 0.68, 0, 7); x.fill();
  }
  let s = 40; const font = () => { x.font = `900 ${s}px "Frank Ruhl Libre", "Tiro Devanagari Hindi", Georgia, serif`; };
  font(); while (s > 14 && x.measureText(name).width > 276) { s -= 2; font(); }
  x.textAlign = 'center'; x.fillText(name, 500, 500 + s * 0.35);
}
