// Home page: the coordinator for page effects, the diffusion load (with its
// stardust opening), and the photography callout. The black hole is in space.js.

// ------------------------------------------------------------- coordination
// Only one effect may own the page at a time ("load" or "hole"). Everything
// else listens and gets out of the way while the page is owned.
window.Stage = {
  owner: null,
  subs: [],
  claim(name) {
    if (this.owner && this.owner !== name) return false;
    this.owner = name;
    this.emit();
    return true;
  },
  release(name) {
    if (this.owner !== name) return;
    this.owner = null;
    this.emit();
  },
  on(fn) { this.subs.push(fn); fn(this.owner); },
  emit() {
    document.documentElement.dataset.stage = this.owner || "";
    this.subs.forEach((fn) => fn(this.owner));
  },
};

// ------------------------------------------------------------- diffusion load
// Dots scattered like stars gather into [MASK] tokens, which are then filled in
// over T timesteps on a cosine schedule (a few at first, many near the end), the
// way a masked diffusion language model denoises a sequence. The real text stays
// in place underneath, so nothing reflows. Click or press a key to skip.
(function () {
  const STEPS = 24;       // T
  const STEP_MS = 100;    // time per step
  const MIN_MASK = 46;    // px: short words share a mask so "[MASK]" stays legible
  const GATHER_MS = 1400; // stardust gathering

  const root = document.documentElement;
  const main = document.querySelector(".column");
  const reveal = () => root.classList.remove("diffuse-pending");
  if (!main || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    reveal();
    return;
  }
  Stage.claim("load");

  // wrap each word in a span (the contact icons are handled as one token)
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.textContent.trim() && !n.parentElement.closest(".links")
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  textNodes.forEach((node) => {
    const frag = document.createDocumentFragment();
    node.textContent.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
      const span = document.createElement("span");
      span.className = "w";
      span.textContent = part;
      frag.appendChild(span);
    });
    node.replaceWith(frag);
  });
  const icons = [...main.querySelectorAll(".links a")];

  const status = document.createElement("div");
  status.className = "diffuse-status";
  status.setAttribute("aria-hidden", "true");
  document.body.appendChild(status);

  let layer = null, dust = null, frame = 0, timer = null, masked = [], t = 0, running = false;

  // Lay out the masks: walk the words line by line, joining neighbours until a
  // mask is wide enough to read.
  function buildMasks() {
    // positioned against the text block itself, so page padding can't shift them
    const about = main.querySelector(".about");
    const origin = about.getBoundingClientRect();
    const groups = [];
    main.querySelectorAll("h1, .role, .links, p:not(.role)").forEach((block) => {
      if (block.classList.contains("links")) {
        const a = icons[0].getBoundingClientRect(), b = icons[icons.length - 1].getBoundingClientRect();
        groups.push({ left: a.left, right: b.right, top: a.top, bottom: a.bottom, els: icons });
        return;
      }
      const mine = [];
      block.querySelectorAll(".w").forEach((el) => {
        [...el.getClientRects()].forEach((r) => {
          const g = mine[mine.length - 1];
          const sameLine = g && Math.abs(g.top - r.top) < r.height / 2;
          if (sameLine && g.right - g.left < MIN_MASK) {
            g.right = r.right;
            g.els.push(el);
          } else {
            mine.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, els: [el] });
          }
        });
      });
      // a leftover narrow mask joins the one before it on the same line
      for (let i = mine.length - 1; i > 0; i--) {
        const g = mine[i], prev = mine[i - 1];
        if (g.right - g.left < MIN_MASK && Math.abs(prev.top - g.top) < 5) {
          prev.right = g.right;
          prev.els.push(...g.els);
          mine.splice(i, 1);
        }
      }
      groups.push(...mine);
    });

    layer = document.createElement("div");
    layer.className = "mask-layer";
    layer.setAttribute("aria-hidden", "true");
    groups.forEach((g) => {
      const m = document.createElement("span");
      const h = g.bottom - g.top;
      m.className = "mask";
      m.textContent = "[MASK]";
      Object.assign(m.style, {
        left: g.left - origin.left + 1 + "px",
        top: g.top - origin.top + h * 0.08 + "px",
        width: Math.max(g.right - g.left - 2, MIN_MASK - 6) + "px",
        height: h * 0.84 + "px",
        fontSize: Math.min(22, Math.max(10, h * 0.5)) + "px",
      });
      layer.appendChild(m);
      g.mask = m;
    });
    about.appendChild(layer);
    return groups;
  }

  // Stardust: dots drift in from all over the screen and settle into the masks.
  function gather(groups, done) {
    const w = window.innerWidth, h = window.innerHeight, dpr = window.devicePixelRatio || 1;
    dust = document.createElement("canvas");
    dust.className = "dust";
    dust.width = w * dpr; dust.height = h * dpr;
    document.body.appendChild(dust);
    const ctx = dust.getContext("2d");
    ctx.scale(dpr, dpr);

    const boxes = groups.map((g) => g.mask.getBoundingClientRect()).filter((r) => r.top < h && r.bottom > 0);
    const area = boxes.reduce((s, r) => s + r.width * r.height, 0) || 1;
    const total = w < 700 ? 900 : 2200;
    const dots = [];
    boxes.forEach((r) => {
      const n = Math.max(5, Math.round((total * r.width * r.height) / area));
      for (let i = 0; i < n; i++) {
        dots.push({
          sx: Math.random() * w, sy: Math.random() * h,
          tx: r.left + Math.random() * r.width, ty: r.top + Math.random() * r.height,
          delay: Math.random() * 0.35, swirl: (Math.random() - 0.5) * 180,
          size: 0.7 + Math.random() * Math.random() * 2.2, a: 0.25 + Math.random() * 0.65,
        });
      }
    });

    let start = null;
    const draw = (now) => {
      if (start === null) start = now;
      const p = Math.min(1, (now - start) / GATHER_MS);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#000";
      dots.forEach((d) => {
        const k = Math.min(1, Math.max(0, (p - d.delay) / (1 - d.delay)));
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        const dx = d.tx - d.sx, dy = d.ty - d.sy, len = Math.hypot(dx, dy) || 1;
        const bend = Math.sin(Math.PI * e) * d.swirl; // curved path, like falling into orbit
        const twinkle = 0.75 + 0.25 * Math.sin(now / 130 + d.sx);
        ctx.globalAlpha = d.a * (k < 1 ? twinkle : 0.35) * Math.min(1, p * 5);
        const s = d.size * (1 - 0.35 * e);
        ctx.fillRect(d.sx + dx * e - (dy / len) * bend, d.sy + dy * e + (dx / len) * bend, s, s);
      });
      if (p < 1) frame = requestAnimationFrame(draw);
      else done();
    };
    frame = requestAnimationFrame(draw);
  }

  function unmask(g) {
    g.mask.remove();
    g.els.forEach((el) => el.classList.add("on", "fresh"));
  }

  function step() {
    t -= 1;
    // cosine schedule: fraction still masked after s = (T - t) / T of the way
    const keep = t <= 0 ? 0 : Math.round(masked.total * Math.cos((Math.PI / 2) * ((STEPS - t) / STEPS)));
    while (masked.length > keep) {
      unmask(masked.splice(Math.floor(Math.random() * masked.length), 1)[0]);
    }
    status.textContent = `t = ${t} · click to skip`;
    if (t <= 0) finish();
  }

  function denoise() {
    layer.classList.remove("waiting");
    if (dust) {
      const d = dust;
      d.classList.add("out"); // cross-fade the dots into the masks
      setTimeout(() => d.remove(), 450);
    }
    timer = setInterval(step, STEP_MS);
  }

  function start() {
    if (!running) return; // skipped while the fonts were loading
    root.classList.add("diffusing");
    masked = buildMasks();
    masked.total = masked.length;
    t = STEPS;
    status.textContent = `t = ${t} · click to skip`;
    reveal();
    layer.classList.add("waiting");
    gather(masked, denoise);
  }

  function finish() {
    if (!running) return;
    running = false;
    clearInterval(timer);
    cancelAnimationFrame(frame);
    if (layer) layer.remove();
    if (dust) dust.remove();
    layer = dust = null;
    root.classList.remove("diffusing");
    reveal();
    status.textContent = ""; // the counter disappears once the text is in
    Stage.release("load");
  }

  running = true;
  document.addEventListener("pointerdown", finish);
  document.addEventListener("keydown", finish);
  window.addEventListener("wheel", finish, { passive: true });
  window.addEventListener("touchmove", finish, { passive: true });
  let width = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth !== width) { width = window.innerWidth; finish(); }
  });

  // measure only once the fonts are in (but never wait long)
  const fonts = document.fonts
    ? Promise.all(["300 44px Roboto", "400 18px Roboto", "400 14px 'Roboto Mono'"].map((f) => document.fonts.load(f)))
    : Promise.resolve();
  Promise.race([fonts.catch(() => {}), new Promise((r) => setTimeout(r, 1200))]).then(start);
})();

// --------------------------------------------------------- photography callout
// Hovering "photography" fans out a few prints from the gallery.
(function () {
  const link = document.querySelector(".photo-link");
  if (!link) return;
  const base = "https://s3.us-east-1.amazonaws.com/shivaen.gallery/";
  const shots = [
    "seattle-aug-2024/frames/seattle_skyline.JPG",
    "japan-oct-2024/frames/tokyo_tower.JPG",
    "nyc_2024/frames/brooklyn_bridge.JPG",
  ];

  const peek = document.createElement("div");
  peek.className = "peek";
  peek.setAttribute("aria-hidden", "true");
  document.body.appendChild(peek);

  function show() {
    if (Stage.owner) return;
    if (!peek.children.length) {
      shots.forEach((s) => {
        const img = document.createElement("img");
        img.src = base + s;
        img.alt = "";
        peek.appendChild(img);
      });
      peek.offsetWidth; // so the first fan-out animates
    }
    const r = link.getBoundingClientRect();
    const half = 175;
    const x = Math.max(half, Math.min(r.left + r.width / 2, document.documentElement.clientWidth - half));
    peek.style.left = x + window.scrollX + "px";
    peek.style.top = r.top + window.scrollY + "px";
    peek.classList.add("on");
  }
  const hide = () => peek.classList.remove("on");

  link.addEventListener("mouseenter", show);
  link.addEventListener("focus", show);
  link.addEventListener("mouseleave", hide);
  link.addEventListener("blur", hide);
  Stage.on((owner) => { if (owner) hide(); });
})();
