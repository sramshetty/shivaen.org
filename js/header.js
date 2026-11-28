// Logo hint: once per page in each tab, {SR} retypes itself as { home() } and
// back, to show that the logo leads home. Not loaded on the home page.
(function () {
  const logo = document.querySelector(".site-header .logo");
  const label = logo && logo.querySelector("span");
  if (!label || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const KEY = "logo-hint:" + location.pathname; // each page shows it once
  const START_MS = 800;   // let the page settle first
  const TYPE_MS = 90;
  const DELETE_MS = 60;
  const HOLD_MS = 1400;   // time to read { home() }

  try {
    if (sessionStorage.getItem(KEY)) return;
  } catch (e) { /* storage blocked: play on every page */ }

  const rest = label.textContent;
  const name = rest.slice(1, -1); // "SR"
  const call = "home()";
  const caret = document.createElement("span");
  caret.className = "logo-caret";

  // each frame: [text before the caret, text after it, time on screen]
  const frames = [];
  for (let i = name.length; i >= 0; i--) frames.push(["{" + name.slice(0, i), "}", DELETE_MS]);
  for (let i = 1; i <= call.length; i++) frames.push(["{ " + call.slice(0, i), " }", i < call.length ? TYPE_MS : HOLD_MS]);
  for (let i = call.length - 1; i > 0; i--) frames.push(["{ " + call.slice(0, i), " }", DELETE_MS]);
  for (let i = 0; i <= name.length; i++) frames.push(["{" + name.slice(0, i), "}", TYPE_MS * 2]);

  function play(i) {
    if (i === frames.length) {
      label.textContent = rest;
      logo.classList.remove("typing");
      return;
    }
    const [before, after, ms] = frames[i];
    label.replaceChildren(before, caret, after);
    setTimeout(play, ms, i + 1);
  }

  function start() {
    // don't spend the one showing on a tab nobody is looking at
    if (document.hidden) {
      document.addEventListener("visibilitychange", start, { once: true });
      return;
    }
    setTimeout(() => {
      try { sessionStorage.setItem(KEY, "1"); } catch (e) {}
      logo.classList.add("typing");
      play(0);
    }, START_MS);
  }
  start();
})();
