// Black hole for the home page. Press and hold: nearby letters spiral into a
// gravity well, and spring home on release. Defers to Stage (see home.js).
//
// To stay smooth, only words within reach of the hole leave the page: they're
// hidden and redrawn on a canvas, copying each letter from one prebuilt image.
(function blackHole() {
  const about = document.querySelector(".about");
  if (!about || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const root = document.documentElement;
  const HOLD_MS = 300;
  const PAD = 4; // px around each cached letter

  const hint = document.createElement("div");
  hint.className = "hole-hint";
  hint.textContent = "press and hold";
  document.body.appendChild(hint);
  let hinted = false;
  Stage.on((owner) => {
    if (owner || hinted) return;
    hinted = true;
    setTimeout(() => { if (!Stage.owner) hint.classList.add("on"); }, 600);
    setTimeout(() => hint.classList.remove("on"), 5000);
  });

  let pending = null, active = null;

  // Draw every distinct letter (per font and colour) once into a single image.
  function buildAtlas(a) {
    const ATLAS_W = 2048; // device px
    const list = [];
    let x = 0, y = 0, row = 0;
    a.words.forEach(({ el, style }) => {
      for (const ch of el.textContent) {
        const key = style.font + "|" + style.color + "|" + ch;
        if (a.sprites.has(key)) continue;
        a.ctx.font = style.font;
        const w = Math.ceil(a.ctx.measureText(ch).width) + PAD * 2;
        const h = Math.ceil(style.asc + style.desc) + PAD * 2;
        const sw = Math.ceil(w * a.dpr), sh = Math.ceil(h * a.dpr);
        if (x + sw > ATLAS_W) { x = 0; y += row; row = 0; }
        const sprite = { sx: x, sy: y, sw, sh, w: sw / a.dpr, h: sh / a.dpr };
        a.sprites.set(key, sprite);
        list.push({ ch, style, sprite });
        x += sw;
        row = Math.max(row, sh);
      }
    });
    const atlas = document.createElement("canvas");
    atlas.width = ATLAS_W;
    atlas.height = Math.max(1, y + row);
    const g = atlas.getContext("2d");
    list.forEach(({ ch, style, sprite }) => {
      g.setTransform(a.dpr, 0, 0, a.dpr, sprite.sx, sprite.sy);
      g.font = style.font;
      g.fillStyle = style.color;
      g.fillText(ch, PAD, PAD + style.asc);
    });
    return atlas;
  }

  // Read every on-screen word's box and style once, before anything changes.
  function survey(a) {
    const styles = new Map();
    const words = [];
    about.querySelectorAll(".w").forEach((el) => {
      const box = el.getBoundingClientRect();
      if (box.bottom < -40 || box.top > a.h + 40) return;
      let style = styles.get(el.parentElement);
      if (!style) {
        const cs = getComputedStyle(el.parentElement);
        const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        a.ctx.font = font;
        const m = a.ctx.measureText("Hg");
        style = {
          font, color: cs.color,
          asc: m.fontBoundingBoxAscent || parseFloat(cs.fontSize) * 0.93,
          desc: m.fontBoundingBoxDescent || parseFloat(cs.fontSize) * 0.24,
        };
        styles.set(el.parentElement, style);
      }
      words.push({ el, box, style, link: el.closest("a"), letters: null });
    });
    return words;
  }

  // Lift a word off the page: hide it and create its moving letters.
  function take(a, word) {
    const node = word.el.firstChild, range = document.createRange();
    word.letters = [];
    for (let i = 0; i < node.textContent.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const r = range.getClientRects()[0];
      if (!r) continue;
      const s = a.sprites.get(word.style.font + "|" + word.style.color + "|" + node.textContent[i]);
      if (!s) continue;
      // sprite centre, placed so the glyph lands exactly on the page's glyph
      const hx = r.left - PAD + s.w / 2, hy = r.top + r.height / 2;
      word.letters.push({ s, hx, hy, x: hx, y: hy, vx: 0, vy: 0, rot: 0, k: 1, phase: 0, seed: Math.random() });
    }
    word.el.classList.add("taken");
    if (word.link) word.link.classList.add("taken");
    a.taken.add(word);
  }

  function putBack(a, word) {
    word.el.classList.remove("taken");
    if (word.link && ![...a.taken].some((o) => o !== word && o.link === word.link)) {
      word.link.classList.remove("taken");
    }
    word.letters = null;
    a.taken.delete(word);
  }

  const distance = (box, x, y) =>
    Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));

  function open(x, y) {
    if (!Stage.claim("hole")) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    const canvas = document.createElement("canvas");
    canvas.className = "hole";
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");

    // soft shadow around the hole, drawn once and scaled
    const halo = document.createElement("canvas");
    halo.width = halo.height = 128;
    const g = halo.getContext("2d");
    const grad = g.createRadialGradient(64, 64, 16, 64, 64, 64);
    grad.addColorStop(0, "rgba(0,0,0,0.28)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);

    const a = { x, y, w, h, dpr, canvas, ctx, halo, sprites: new Map(), taken: new Set(),
      held: 0, released: 0, size: 0, last: null, raf: 0 };
    a.words = survey(a);
    a.atlas = buildAtlas(a);
    document.body.appendChild(canvas);
    window.getSelection().removeAllRanges();
    hint.classList.remove("on");
    root.classList.add("holing");
    active = a;
    a.raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    const a = active;
    if (!a) return;
    const dt = a.last === null ? 0.016 : Math.min(0.033, (now - a.last) / 1000);
    a.last = now;
    if (a.released) a.released += dt; else a.held += dt;
    const charge = Math.min(1, 0.25 + a.held / 1.6);
    const reach = 90 + 190 * charge; // fewer letters in motion keeps it smooth
    const goal = a.released ? 0 : 9 + 17 * charge;
    a.size += (goal - a.size) * Math.min(1, dt * 9);

    if (!a.released) {
      a.words.forEach((word) => {
        if (!word.letters && distance(word.box, a.x, a.y) < reach) take(a, word);
      });
    }

    const ease = Math.min(1, dt * 9), damp = Math.exp(-15 * dt);
    const rotDecay = Math.exp(-11 * dt), grow = Math.min(1, dt * 10);
    let settled = true;
    a.taken.forEach((word) => {
      let home = true;
      for (const c of word.letters) {
        if (a.released) {
          // damped spring home, with a little overshoot
          c.vx += (c.hx - c.x) * 190 * dt; c.vy += (c.hy - c.y) * 190 * dt;
          c.vx *= damp; c.vy *= damp;
          c.x += c.vx * dt; c.y += c.vy * dt;
          c.rot *= rotDecay;
          c.k += (1 - c.k) * grow;
        } else {
          const dx = c.hx - a.x, dy = c.hy - a.y, d = Math.sqrt(dx * dx + dy * dy);
          const pull = d < reach ? Math.pow(1 - d / reach, 1.4) * Math.min(1, charge * 1.2) : 0;
          let tx = c.hx, ty = c.hy, rot = 0, k = 1;
          if (pull > 0.004) {
            c.phase += dt * pull * pull * 7; // closer letters orbit faster
            const r = Math.max(d * (1 - pull * 0.95), Math.min(d, a.size * (1.2 + c.seed * 0.9)));
            const swirl = pull * 2.4 + c.phase;
            const ang = Math.atan2(dy, dx) + swirl;
            tx = a.x + Math.cos(ang) * r; ty = a.y + Math.sin(ang) * r;
            rot = swirl % (Math.PI * 2);
            if (rot > Math.PI) rot -= Math.PI * 2;
            k = 1 - 0.55 * pull * Math.max(0, 1 - (r - a.size) / 70);
          } else {
            c.phase = 0;
          }
          c.x += (tx - c.x) * ease; c.y += (ty - c.y) * ease;
          c.rot += (rot - c.rot) * ease; c.k += (k - c.k) * ease;
        }
        if (Math.abs(c.hx - c.x) + Math.abs(c.hy - c.y) > 0.4 || Math.abs(c.rot) > 0.02) home = false;
      }
      if (!home) settled = false;
      // hand words the hole has moved away from back to the page
      else if (!a.released && distance(word.box, a.x, a.y) >= reach) putBack(a, word);
    });

    paint(a, now);
    if (a.released && (settled || a.released > 1.4)) close();
    else a.raf = requestAnimationFrame(frame);
  }

  function paint(a, now) {
    const { ctx, dpr } = a;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, a.canvas.width, a.canvas.height);
    a.taken.forEach((word) => {
      for (const c of word.letters) {
        const s = c.s;
        if (Math.abs(c.rot) < 0.01 && Math.abs(c.k - 1) < 0.01) {
          // barely disturbed: a straight pixel copy is cheaper and stays sharp
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(a.atlas, s.sx, s.sy, s.sw, s.sh,
            Math.round(c.x * dpr - s.sw / 2), Math.round(c.y * dpr - s.sh / 2), s.sw, s.sh);
          continue;
        }
        const cos = Math.cos(c.rot) * c.k * dpr, sin = Math.sin(c.rot) * c.k * dpr;
        ctx.setTransform(cos, sin, -sin, cos, c.x * dpr, c.y * dpr);
        ctx.drawImage(a.atlas, s.sx, s.sy, s.sw, s.sh, -s.w / 2, -s.h / 2, s.w, s.h);
      }
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (a.size < 0.5) return;
    const glow = a.size * 3.2;
    ctx.drawImage(a.halo, a.x - glow, a.y - glow, glow * 2, glow * 2);
    // accretion disc: two thin spinning ellipses
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1;
    [[2.1, 0.55, 260], [2.7, 0.75, -410]].forEach(([rx, alpha, speed]) => {
      ctx.globalAlpha = alpha;
      ctx.setLineDash([a.size * 0.9, a.size * 0.45]);
      ctx.lineDashOffset = (now / speed) * a.size * 3;
      ctx.beginPath(); ctx.ellipse(a.x, a.y, a.size * rx, a.size * rx * 0.38, -0.35, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000";
    ctx.beginPath(); ctx.arc(a.x, a.y, a.size, 0, Math.PI * 2); ctx.fill();
  }

  function release() {
    clearTimeout(pending && pending.timer);
    pending = null;
    if (active && !active.released) active.released = 0.001;
  }
  function close() {
    const a = active;
    if (!a) return;
    cancelAnimationFrame(a.raf);
    [...a.taken].forEach((word) => putBack(a, word));
    a.canvas.remove();
    active = null;
    root.classList.remove("holing");
    Stage.release("hole");
  }

  // capture phase: runs before the load's "click to skip", so a skipping click
  // never opens a hole as well
  document.addEventListener("pointerdown", (e) => {
    if (Stage.owner || e.button !== 0) return;
    if (e.target.closest("a, button, header")) return;
    // on touch screens, only from blank space, so text selection and scrolling work
    if (e.pointerType === "touch" && e.target.closest(".w, p, h1")) return;
    const x = e.clientX, y = e.clientY;
    pending = { x, y, timer: setTimeout(() => { pending = null; open(x, y); }, HOLD_MS) };
  }, true);
  document.addEventListener("pointermove", (e) => {
    if (pending && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > 8) release(); // a drag: selecting text
    if (active && !active.released) { active.x = e.clientX; active.y = e.clientY; }
  });
  ["pointerup", "pointercancel"].forEach((type) => document.addEventListener(type, release));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") release(); });
  document.addEventListener("contextmenu", (e) => { if (active) e.preventDefault(); });
  document.addEventListener("touchmove", (e) => { if (active) e.preventDefault(); }, { passive: false });
  // anything that moves the page under the canvas ends it at once
  ["blur", "resize", "scroll"].forEach((type) => window.addEventListener(type, () => {
    release();
    close();
  }, { passive: true }));
})();
