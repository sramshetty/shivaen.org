// Home page: a masked-diffusion style load, and the photography callout.

// ------------------------------------------------------------- diffusion load
// Every piece of text starts as [MASK] and is filled in over T timesteps, on a
// cosine schedule (a few at first, many near the end), the way a masked
// diffusion language model denoises a sequence. The real text stays in place
// underneath, so nothing reflows. Click or press a key to skip.
// A small counter shows the current timestep while it runs.
(function () {
  const STEPS = 24;       // T
  const STEP_MS = 110;    // time per step
  const MIN_MASK = 46;    // px: short words share a mask so "[MASK]" stays legible

  const root = document.documentElement;
  const main = document.querySelector(".column");
  const reveal = () => root.classList.remove("diffuse-pending");
  if (!main || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    reveal();
    return;
  }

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

  let layer = null, timer = null, masked = [], t = 0;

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

  function start() {
    root.classList.add("diffusing");
    masked = buildMasks();
    masked.total = masked.length;
    t = STEPS;
    status.textContent = `t = ${t} · click to skip`;
    reveal();
    timer = setInterval(step, STEP_MS);
  }

  function finish() {
    clearInterval(timer);
    timer = null;
    if (layer) layer.remove();
    layer = null;
    root.classList.remove("diffusing");
    status.textContent = ""; // the counter disappears once the text is in
  }

  document.addEventListener("pointerdown", () => { if (timer) finish(); });
  document.addEventListener("keydown", () => { if (timer) finish(); });
  let width = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth !== width) { width = window.innerWidth; if (timer) finish(); }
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
})();
