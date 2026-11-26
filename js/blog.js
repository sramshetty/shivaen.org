// Blog runtime: table of contents, reading progress, scroll reveals,
// and a small harness for canvas animations embedded in posts.
//
// Animated figure usage in a post:
//
//   <figure class="anim" data-anim="my-thing"><canvas></canvas>
//     <figcaption>…</figcaption></figure>
//
//   <script>
//     Blog.anim("my-thing", (ctx, w, h) => {
//       // one-time setup here; return a per-frame draw function
//       return (t, mouse) => { /* t = seconds while playing */ };
//     });
//   </script>
//
// The harness handles DPR scaling, resizing, playing only while on screen,
// click-to-pause, and prefers-reduced-motion (draws a single still frame).

(function () {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const registry = {};

  // ------------------------------------------------------------------ theme
  // Runs immediately (this script is in <head>) so there's no light flash.
  const root = document.documentElement;
  const stored = localStorage.getItem("blog-theme");
  const osDark = window.matchMedia("(prefers-color-scheme: dark)");
  root.dataset.theme = stored || (osDark.matches ? "dark" : "light");
  osDark.addEventListener("change", (e) => {
    if (!localStorage.getItem("blog-theme")) setTheme(e.matches ? "dark" : "light");
  });

  let colorCache = {};
  function setTheme(t) {
    root.dataset.theme = t;
    colorCache = {};
    document.dispatchEvent(new CustomEvent("blog:theme", { detail: t }));
  }

  window.Blog = {
    anim(name, setup) { registry[name] = setup; },
    fx: null, // set below
    // Current value of a CSS colour token, e.g. Blog.color("--ink"). Use in canvas code.
    color(name) {
      return colorCache[name] || (colorCache[name] = getComputedStyle(root).getPropertyValue(name).trim());
    },
  };

  function initThemeToggle() {
    const nav = document.querySelector(".site-header nav");
    if (!nav) return;
    const btn = document.createElement("button");
    btn.className = "theme-toggle";
    const label = () => btn.setAttribute("aria-label", root.dataset.theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
    label();
    nav.appendChild(btn);

    btn.addEventListener("click", () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      localStorage.setItem("blog-theme", next);
      if (!document.startViewTransition || reduced) { setTheme(next); label(); return; }
      // wipe the new theme in as a circle growing from the button
      const r = btn.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      root.style.setProperty("--vt-x", x + "px");
      root.style.setProperty("--vt-y", y + "px");
      root.style.setProperty("--vt-r", Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + "px");
      document.startViewTransition(() => { setTheme(next); label(); });
    });
  }

  // ---------------------------------------------------------------- reveals
  function initReveals() {
    const els = document.querySelectorAll(".reveal");
    if (reduced || !("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    els.forEach((el, i) => {
      el.style.transitionDelay = (el.dataset.delay || 0) + "ms";
      io.observe(el);
    });
  }

  // ---------------------------------------------------- toc + progress bar
  function initToc() {
    const prose = document.querySelector(".prose");
    const toc = document.querySelector(".toc");
    const bar = document.querySelector(".progress");
    if (!prose) return;

    const heads = [...prose.querySelectorAll("h2, h3")];
    const links = [];

    if (toc && heads.length) {
      const ol = toc.querySelector("ol");
      ol.insertAdjacentHTML("afterbegin", '<span class="track"></span><span class="fill"></span>');
      heads.forEach((h) => {
        if (!h.id) h.id = h.textContent.trim().toLowerCase().replace(/[^\w]+/g, "-").replace(/^-|-$/g, "");
        const li = document.createElement("li");
        li.className = h.tagName.toLowerCase();
        li.innerHTML = `<a href="#${h.id}"></a>`;
        li.firstChild.textContent = h.textContent;
        ol.appendChild(li);
        links.push(li.firstChild);
      });
      toc.classList.add("ready");
    }

    const fill = toc && toc.querySelector(".fill");
    let ticking = false;

    function update() {
      ticking = false;
      const start = prose.offsetTop;
      const end = start + prose.offsetHeight - window.innerHeight * 0.7;
      const p = Math.min(1, Math.max(0, (window.scrollY - start + window.innerHeight * 0.3) / (end - start)));
      if (bar) bar.style.transform = `scaleX(${p})`;
      if (fill) fill.style.transform = `scaleY(${p})`;

      // active = last heading above the upper third of the viewport
      let active = -1;
      const line = window.innerHeight * 0.33;
      heads.forEach((h, i) => { if (h.getBoundingClientRect().top < line) active = i; });
      links.forEach((a, i) => a.classList.toggle("active", i === active));
    }

    window.addEventListener("scroll", () => {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener("resize", update);
    update();
  }

  // ------------------------------------------------------ animated figures
  function initAnims() {
    document.querySelectorAll(".anim[data-anim]").forEach((fig) => {
      const setup = registry[fig.dataset.anim];
      const canvas = fig.querySelector("canvas");
      if (!setup || !canvas) return;

      const ctx = canvas.getContext("2d");
      const label = document.createElement("span");
      label.className = "anim-state";
      fig.appendChild(label);

      let draw, w, h, raf = null, visible = false, paused = reduced;
      let t = 0, last = 0;
      const mouse = { x: -1e4, y: -1e4, inside: false };

      function size() {
        const dpr = window.devicePixelRatio || 1;
        w = canvas.clientWidth; h = canvas.clientHeight;
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw = setup(ctx, w, h);
        draw(t, mouse);
      }

      function frame(now) {
        t += Math.min(0.05, (now - last) / 1000);
        last = now;
        draw(t, mouse);
        raf = requestAnimationFrame(frame);
      }

      function sync() {
        const run = visible && !paused;
        label.textContent = paused ? "▶ play" : "❚❚ pause";
        if (run && raf === null) { last = performance.now(); raf = requestAnimationFrame(frame); }
        if (!run && raf !== null) { cancelAnimationFrame(raf); raf = null; }
      }

      canvas.addEventListener("click", () => { paused = !paused; sync(); });
      document.addEventListener("blog:theme", () => { if (raf === null && draw) draw(t, mouse); });
      canvas.addEventListener("pointermove", (e) => {
        const r = canvas.getBoundingClientRect();
        mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.inside = true;
        if (raf === null) draw(t, mouse);
      });
      canvas.addEventListener("pointerleave", () => {
        mouse.x = mouse.y = -1e4; mouse.inside = false;
        if (raf === null) draw(t, mouse);
      });

      new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }).observe(canvas);
      new ResizeObserver(() => size()).observe(canvas);
      size(); sync();
    });
  }

  // -------------------------------------------------------------- footnotes
  // Markup:  text<a class="fn-ref" href="#fn-x"></a>
  //          <section class="footnotes"><ol><li id="fn-x" data-fx="confetti">…</li></ol></section>
  // Refs are numbered automatically. On wide screens each note is cloned into
  // the right margin beside its ref (and the bottom list hidden); on narrow
  // screens the bottom list is used. The note's effect plays once, the first
  // time it scrolls into view.
  const wideQuery = window.matchMedia("(min-width: 1200px)");

  function initFootnotes() {
    const prose = document.querySelector(".prose");
    const list = document.querySelector(".footnotes ol");
    if (!prose || !list) return;

    const notes = [];
    prose.querySelectorAll("a.fn-ref").forEach((ref) => {
      const id = ref.getAttribute("href").slice(1);
      const li = document.getElementById(id);
      if (!li || notes.some((n) => n.li === li)) return;
      const num = notes.length + 1;

      ref.textContent = num;
      ref.id = "ref-" + id;
      list.appendChild(li); // keep the bottom list in citation order
      li.insertAdjacentHTML("beforeend", ` <a class="fn-back" href="#ref-${id}" aria-label="Back to text">↩︎</a>`);

      // margin copy, placed right after the block that cites it
      const side = document.createElement("aside");
      side.className = "sidenote";
      side.innerHTML = `<span class="sn-num">${num}</span>`;
      li.childNodes.forEach((c) => { if (!(c.classList && c.classList.contains("fn-back"))) side.appendChild(c.cloneNode(true)); });
      let block = ref;
      while (block.parentElement !== prose) block = block.parentElement;
      block.after(side);

      const note = { ref, li, side, fx: li.dataset.fx, played: false };
      notes.push(note);

      const hl = (on) => { ref.classList.toggle("hl", on); side.classList.toggle("hl", on); };
      [ref, side].forEach((el) => {
        el.addEventListener("mouseenter", () => hl(true));
        el.addEventListener("mouseleave", () => hl(false));
      });
    });
    if (!notes.length) return;

    // Stack sidenotes beside their refs without overlapping each other or wide figures.
    function layout() {
      const wide = wideQuery.matches;
      document.body.classList.toggle("has-sidenotes", wide);
      if (!wide) return;
      const base = prose.getBoundingClientRect().top;
      const blocks = [...prose.querySelectorAll(".wide")].map((f) => {
        const r = f.getBoundingClientRect();
        return [r.top - base, r.bottom - base];
      });
      let floor = 0;
      notes.forEach(({ ref, side }) => {
        const h = side.offsetHeight;
        let top = Math.max(ref.getBoundingClientRect().top - base - 4, floor);
        blocks.forEach(([a, b]) => { if (top < b && top + h > a) top = b + 16; });
        side.style.top = top + "px";
        floor = top + h + 16;
      });
    }
    layout();
    window.addEventListener("resize", layout);
    wideQuery.addEventListener("change", layout);
    if (document.fonts) document.fonts.ready.then(layout);
    new ResizeObserver(layout).observe(prose);

    // Play each note's effect the first time it (or its margin copy) comes into view.
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        const note = notes.find((n) => n.side === e.target || n.li === e.target);
        e.target.classList.add("in");
        if (note.played) return;
        note.played = true;
        if (!reduced && note.fx && effects[note.fx]) effects[note.fx](e.target, note.ref);
      });
    }, { rootMargin: "0px 0px -15% 0px" });
    notes.forEach((n) => { io.observe(n.side); io.observe(n.li); });
  }

  // ---------------------------------------------------------- note effects
  // Each effect gets the note element that came into view and the ref in the text.
  const effects = {};
  window.Blog.fx = (name, fn) => { effects[name] = fn; };

  // page coordinates of an element's centre, for absolutely positioned bits
  function centre(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2 + window.scrollX, y: r.top + r.height / 2 + window.scrollY };
  }
  // where bursts start: the margin note's number, or the list number on narrow screens
  function origin(el) {
    const num = el.querySelector(".sn-num");
    if (num) return centre(num);
    const r = el.getBoundingClientRect();
    return { x: r.left - 14 + window.scrollX, y: r.top + 12 + window.scrollY };
  }
  const rand = (a, b) => a + Math.random() * (b - a);

  // A burst of black-and-grey bits from the note number, falling under "gravity".
  Blog.fx("confetti", (el) => {
    const o = origin(el);
    for (let i = 0; i < 28; i++) {
      const bit = document.createElement("span");
      const s = rand(3, 8);
      bit.className = "fx-bit";
      Object.assign(bit.style, {
        left: o.x + "px", top: o.y + "px",
        width: s + "px", height: (Math.random() < 0.5 ? s : s / 3) + "px",
        borderRadius: Math.random() < 0.3 ? "50%" : "0",
        background: Math.random() < 0.7 ? "var(--ink)" : "var(--mute)",
      });
      document.body.appendChild(bit);
      const a = rand(0, Math.PI * 2), v = rand(40, 110);
      const dx = Math.cos(a) * v, dy = Math.sin(a) * v - 50;
      bit.animate([
        { transform: "translate(0,0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) rotate(${rand(-360, 360)}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx * 1.3}px,${dy + 140}px) rotate(${rand(-720, 720)}deg)`, opacity: 0 },
      ], { duration: rand(1100, 1700), easing: "cubic-bezier(.2,.6,.4,1)" }).onfinish = () => bit.remove();
    }
  });

  // Types out a shrug after the note, then waves its arms a few times.
  Blog.fx("shrug", (el) => {
    const s = document.createElement("span");
    s.className = "fx-shrug";
    s.setAttribute("aria-hidden", "true");
    el.appendChild(s);
    const full = "¯\\_(ツ)_/¯", down = "_/¯(ツ)¯\\_";
    let i = 0;
    const type = setInterval(() => {
      s.textContent = full.slice(0, ++i);
      if (i < full.length) return;
      clearInterval(type);
      let k = 0;
      const wave = setInterval(() => {
        s.textContent = k % 2 ? full : down;
        if (++k > 5) { clearInterval(wave); s.textContent = full; }
      }, 220);
    }, 70);
  });

  // Hand-drawn loop around the number in the text, drawn like a pen stroke.
  Blog.fx("scribble", (el, ref) => {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "fx-scribble");
    svg.setAttribute("viewBox", "0 0 40 30");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", "M30 6 C22 1, 6 3, 4 13 C2 23, 18 29, 30 25 C39 21, 39 9, 26 4 C22 3, 18 4, 16 5");
    svg.appendChild(path);
    ref.appendChild(svg);
    const len = path.getTotalLength();
    path.style.strokeDasharray = len;
    path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
      { duration: 700, easing: "cubic-bezier(.6,0,.3,1)", fill: "forwards" });
  });

  // Drops in from above and bounces to rest.
  Blog.fx("bonk", (el) => {
    el.animate([
      { transform: "translateY(-90px) rotate(-6deg)", opacity: 0 },
      { transform: "translateY(0) rotate(0)", opacity: 1, offset: 0.4 },
      { transform: "translateY(-22px) rotate(3deg)", offset: 0.6 },
      { transform: "translateY(0) rotate(0)", offset: 0.78 },
      { transform: "translateY(-6px) rotate(-1deg)", offset: 0.9 },
      { transform: "translateY(0) rotate(0)" },
    ], { duration: 1000, easing: "ease-in" });
  });

  // Jelly wobble.
  Blog.fx("wobble", (el) => {
    el.animate([
      { transform: "none" },
      { transform: "scale(1.25, .75)" },
      { transform: "scale(.75, 1.25)" },
      { transform: "scale(1.15, .85)" },
      { transform: "scale(.95, 1.05)" },
      { transform: "scale(1.05, .95)" },
      { transform: "none" },
    ], { duration: 900, easing: "ease-out" });
  });

  // ------------------------------------------------------------ references
  // Inline:  <a class="cite" href="#ref-key"></a>   → becomes [n]
  // List:    <section class="references"><ol><li id="ref-key">…</li></ol></section>
  // Numbered by first citation; hovering a cite previews the entry.
  function initReferences() {
    const list = document.querySelector(".references ol");
    if (!list) return;
    const order = [];
    const cites = [...document.querySelectorAll("a.cite")];

    cites.forEach((a) => {
      const li = document.getElementById(a.getAttribute("href").slice(1));
      if (!li) return;
      if (!order.includes(li)) order.push(li);
      li._cites = (li._cites || 0) + 1;
      a.id = `${li.id}-c${li._cites}`;
      a.textContent = `[${order.indexOf(li) + 1}]`;
      a._ref = li;
    });
    // cited entries first, in citation order; uncited ones keep their place after
    order.forEach((li) => list.appendChild(li));
    [...list.children].filter((li) => !order.includes(li)).forEach((li) => list.appendChild(li));

    // backlinks: ↩ for one citation, ↩ a b c for several
    order.forEach((li) => {
      const n = li._cites;
      const links = Array.from({ length: n }, (_, k) =>
        `<a class="fn-back" href="#${li.id}-c${k + 1}" aria-label="Back to citation ${k + 1}">${n === 1 ? "↩︎" : String.fromCharCode(97 + k)}</a>`).join(" ");
      li.insertAdjacentHTML("beforeend", ` <span class="ref-backs">${n > 1 ? "↩︎ " : ""}${links}</span>`);
    });

    // hover / focus preview
    const pop = document.createElement("div");
    pop.className = "cite-pop";
    pop.setAttribute("role", "tooltip");
    document.body.appendChild(pop);
    let hideTimer;
    const show = (a) => {
      clearTimeout(hideTimer);
      pop.innerHTML = "";
      a._ref.childNodes.forEach((c) => { if (!(c.classList && c.classList.contains("ref-backs"))) pop.appendChild(c.cloneNode(true)); });
      const r = a.getBoundingClientRect();
      const w = Math.min(360, window.innerWidth - 24);
      pop.style.width = w + "px";
      pop.style.left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12)) + window.scrollX + "px";
      pop.style.top = r.top + window.scrollY - 10 + "px";
      pop.classList.add("on");
    };
    const hide = () => { hideTimer = setTimeout(() => pop.classList.remove("on"), 120); };
    cites.forEach((a) => {
      if (!a._ref) return;
      a.addEventListener("mouseenter", () => show(a));
      a.addEventListener("focus", () => show(a));
      a.addEventListener("mouseleave", hide);
      a.addEventListener("blur", hide);
    });
    pop.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    pop.addEventListener("mouseleave", hide);
  }

  // -------------------------------------------------------- streaming text
  // <p class="stream">…</p> types itself out in token-sized chunks when it
  // scrolls into view, at an uneven pace like a model streaming. Markup inside
  // is preserved; the text is already laid out, so nothing reflows.
  function initStreams() {
    const els = document.querySelectorAll(".stream");
    if (!els.length) return;
    if (reduced) return;

    const tokenize = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      const toks = [];
      texts.forEach((node) => {
        // words split into ≤4-letter pieces, punctuation and spaces on their own: roughly BPE-sized
        const parts = node.textContent.match(/\s+|[A-Za-z]{1,4}|\d{1,3}|[^\sA-Za-z\d]/g) || [];
        const frag = document.createDocumentFragment();
        parts.forEach((p) => {
          if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(p)); return; }
          const s = document.createElement("span");
          s.className = "tok";
          s.textContent = p;
          frag.appendChild(s);
          toks.push(s);
        });
        node.replaceWith(frag);
      });
      return toks;
    };

    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        const toks = e.target._toks;
        const caret = document.createElement("span");
        caret.className = "stream-caret";
        let i = 0;
        const next = () => {
          if (i >= toks.length) { setTimeout(() => caret.remove(), 900); return; }
          // emit 1–3 tokens per tick, with jittery gaps and the odd longer "think"
          const burst = 1 + Math.floor(Math.random() * 3);
          for (let k = 0; k < burst && i < toks.length; k++) toks[i++].classList.add("on");
          toks[i - 1].after(caret);
          setTimeout(next, Math.random() < 0.06 ? 260 : 25 + Math.random() * 45);
        };
        next();
      });
    }, { rootMargin: "0px 0px -20% 0px" });

    els.forEach((el) => {
      el._toks = tokenize(el);
      el.classList.add("streaming");
      io.observe(el);
    });
  }

  // ------------------------------------------------------- decoding figure
  // <figure class="decode" data-decode="name"><figcaption>…</figcaption></figure>
  // Blog.decode("name", { prompt: "…", steps: [{ pick: " the", top: [[" the", .5], [" a", .2], …] }, …] })
  // Each step: candidate bars grow, a sampler flickers over them and lands on
  // `pick`, and that token is appended to the text. Plays while on screen.
  const decoders = {};
  window.Blog.decode = (name, spec) => { decoders[name] = spec; };

  function initDecoders() {
    document.querySelectorAll("figure.decode[data-decode]").forEach((fig) => {
      const spec = decoders[fig.dataset.decode];
      if (!spec) return;
      const steps = spec.steps.map((s) => {
        const top = s.top.slice();
        if (!top.some(([t]) => t === s.pick)) top.push([s.pick, 0]);
        return { pick: s.pick, top, idx: top.findIndex(([t]) => t === s.pick) };
      });
      const rows = Math.max(...steps.map((s) => s.top.length));
      const show = (t) => t.replace(/^ /, "·").replace(/\n/g, "↵");

      fig.insertAdjacentHTML("afterbegin", `
        <div class="dc-panel">
          <div class="dc-text"><span class="dc-prompt"></span><span class="dc-out"></span><span class="dc-caret"></span></div>
          <div class="dc-dist">${'<div class="dc-row"><span class="dc-tok"></span><span class="dc-bar"><i></i></span><span class="dc-p"></span></div>'.repeat(rows)}</div>
          <div class="dc-ctrl">
            <button class="dc-play" aria-label="Play or pause"></button>
            <button class="dc-step" aria-label="Next token">step →</button>
            <button class="dc-reset" aria-label="Restart">↺</button>
            <span class="dc-count"></span>
          </div>
        </div>`);
      const $ = (s) => fig.querySelector(s);
      $(".dc-prompt").textContent = spec.prompt;
      const out = $(".dc-out"), rowEls = [...fig.querySelectorAll(".dc-row")];
      const playBtn = $(".dc-play"), count = $(".dc-count");

      let i = 0, gen = 0, playing = !reduced, visible = false;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));

      function setDist(s, grow) {
        rowEls.forEach((row, k) => {
          const c = s.top[k];
          row.classList.remove("on", "picked");
          row.style.visibility = c ? "visible" : "hidden";
          if (!c) return;
          row.querySelector(".dc-tok").textContent = show(c[0]);
          row.querySelector(".dc-p").textContent = c[1].toFixed(2);
          const bar = row.querySelector("i");
          if (grow) {
            bar.style.transition = "none"; bar.style.transform = "scaleX(0)";
            bar.offsetWidth; // restart transition
            bar.style.transition = "";
            bar.style.transitionDelay = k * 40 + "ms";
          }
          bar.style.transform = `scaleX(${c[1]})`;
        });
      }
      function emit(s) {
        const span = document.createElement("span");
        span.className = "dc-new";
        span.textContent = s.pick;
        out.appendChild(span);
        rowEls.forEach((r, k) => r.classList.toggle("picked", k === s.idx));
      }
      function label() {
        count.textContent = `token ${i} / ${steps.length}`;
        playBtn.textContent = playing ? "❚❚" : "▶";
      }
      function renderUpTo(n) {
        out.textContent = "";
        steps.slice(0, n).forEach((s) => {
          const span = document.createElement("span");
          span.textContent = s.pick;
          out.appendChild(span);
        });
        setDist(steps[Math.max(0, Math.min(n, steps.length) - 1)] || steps[0], false);
        if (n > 0) rowEls.forEach((r, k) => r.classList.toggle("picked", k === steps[n - 1].idx));
        i = n; label();
      }

      async function step(my) {
        const s = steps[i];
        setDist(s, true);
        await wait(420); if (my !== gen) return false;
        // sampler: flicker across candidates, slowing down, landing on the pick
        const n = s.top.length, hops = 2 * n + s.idx;
        for (let h = 0; h <= hops; h++) {
          rowEls.forEach((r, k) => r.classList.toggle("on", k === h % n));
          await wait(28 + 120 * Math.pow(h / hops, 3)); if (my !== gen) return false;
        }
        rowEls.forEach((r) => r.classList.remove("on"));
        emit(s); i++; label();
        await wait(360);
        return my === gen;
      }

      async function run() {
        const my = ++gen;
        while (my === gen && playing && visible) {
          if (i >= steps.length) {
            await wait(2600); if (my !== gen) return;
            renderUpTo(0); await wait(400); if (my !== gen) return;
            continue;
          }
          if (!(await step(my))) return;
        }
      }
      function sync() { label(); if (playing && visible) run(); else gen++; }

      playBtn.addEventListener("click", () => {
        playing = !playing;
        if (playing) renderUpTo(i); // tidy any half-finished step
        sync();
      });
      $(".dc-step").addEventListener("click", () => {
        playing = false; gen++;
        if (i >= steps.length) renderUpTo(0);
        else { renderUpTo(i); setDist(steps[i], true); emit(steps[i]); i++; }
        label();
      });
      $(".dc-reset").addEventListener("click", () => { gen++; renderUpTo(0); sync(); });

      new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }, { threshold: 0.4 }).observe(fig);
      // reduced motion: start on the finished sentence; step/play still work
      renderUpTo(reduced ? steps.length : 0);
    });
  }

  // -------------------------------------------------------- cite this post
  // <section class="cite-post"></section> → plain-text citation + BibTeX with
  // a copy button. Reads the post's <h1>, <time datetime>, <meta name="author">,
  // and the page URL (shivaen.org/blog/<file> when opened locally).
  const SITE = "https://shivaen.org";

  function initCitePost() {
    const box = document.querySelector(".cite-post");
    if (!box) return;
    const title = document.querySelector(".post-head h1").textContent.trim();
    const author = (document.querySelector('meta[name="author"]') || {}).content || "Shivaen Ramshetty";
    const iso = (document.querySelector(".post-head time[datetime]") || {}).getAttribute?.("datetime");
    const date = iso ? new Date(iso + "T12:00:00") : new Date();
    const year = date.getFullYear();
    const mon = date.toLocaleString("en-US", { month: "short" });
    const url = location.protocol.startsWith("http")
      ? location.origin + location.pathname
      : SITE + "/blog/" + location.pathname.split("/").pop();

    const last = author.split(" ").pop().toLowerCase();
    // key: lastname + year + first three meaningful title words, e.g. ramshetty2026gziplanguagemodel
    // (override with <section class="cite-post" data-key="…">)
    const stop = new Set("a an the and or but of on in to for with by at from as is are be can do does how what why when your my i we vs".split(" "));
    const words = (title.toLowerCase().normalize("NFKD").match(/[a-z0-9]+/g) || []).filter((w) => !stop.has(w));
    const key = box.dataset.key || `${last}${year}${words.slice(0, 3).join("") || "post"}`;
    const bib = [
      `@misc{${key},`,
      `  author = {${author}},`,
      `  title  = {${title.replace(/([{}])/g, "\\$1")}},`,
      `  year   = {${year}},`,
      `  month  = {${mon.toLowerCase()}},`,
      `  url    = {${url}},`,
      `  note   = {Blog post}`,
      `}`,
    ].join("\n");

    box.innerHTML = `
      <p class="fn-label">Cite this post</p>
      <p class="cp-plain"></p>
      <div class="cp-bib"><pre><code></code></pre><button class="cp-copy" aria-label="Copy BibTeX"><span>copy</span></button></div>`;
    box.querySelector(".cp-plain").innerHTML = `${author}. “<em></em>.” <i>shivaen.org</i>, ${mon} ${year}. <a></a>`;
    box.querySelector(".cp-plain em").textContent = title;
    const link = box.querySelector(".cp-plain a");
    link.href = url; link.textContent = url;
    box.querySelector("code").textContent = bib;

    const btn = box.querySelector(".cp-copy");
    let t;
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(bib);
      } catch {
        // file:// or older browsers: select the text so ⌘/Ctrl-C works
        const r = document.createRange();
        r.selectNodeContents(box.querySelector("code"));
        getSelection().removeAllRanges(); getSelection().addRange(r);
        document.execCommand && document.execCommand("copy");
      }
      btn.classList.remove("done"); void btn.offsetWidth;
      btn.classList.add("done");
      btn.firstChild.textContent = "copied ✓";
      clearTimeout(t);
      t = setTimeout(() => { btn.classList.remove("done"); btn.firstChild.textContent = "copy"; }, 1600);
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    initCitePost();
    initReferences();
    initDecoders();
    initThemeToggle();
    initReveals();
    initToc();
    initAnims();
    initFootnotes();
    initStreams(); // last, so footnote/citation numbers are already in the text
  });
})();
