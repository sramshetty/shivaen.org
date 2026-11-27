function openAlbum(id, fromHistory) {
    hideAlbum();
    const album = document.getElementById('album-' + id);
    const card = document.getElementById('card-' + id);
    album.scrollTop = 0;
    album.classList.add('album--active');
    card.classList.add('card--active');
    document.documentElement.classList.add('album-open'); // locks page scroll
    lazyLoadAlbum(album);
    buildFilmStrip(album);
    wasDone = false;
    updateProgress(album);
    closeBtn.focus({ preventScroll: true });
    // an entry in history so the browser / phone back gesture closes the album
    if (!fromHistory) history.pushState({ album: id }, '');
}

// Hide whatever album is open (DOM only; history is handled by the callers).
function hideAlbum() {
    const albumActv = document.querySelector('.album--active');
    const cardActv = document.querySelector('.card--active');
    if (albumActv) albumActv.classList.remove('album--active');
    if (cardActv) cardActv.classList.remove('card--active');
    document.documentElement.classList.remove('album-open');
    if (typeof closeFilm === 'function') closeFilm();
}

// Close from the UI: step back through history if we added an entry, so
// back/forward stay consistent; otherwise just hide.
function closeAll() {
    if (!document.querySelector('.album--active')) return;
    if (history.state && history.state.album) history.back();
    else hideAlbum();
}

// A reload keeps the old history entry but starts with every album closed.
if (history.state && history.state.album) history.replaceState(null, '');

window.addEventListener('popstate', (e) => {
    if (e.state && e.state.album) openAlbum(e.state.album, true);
    else hideAlbum();
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAll();
});

/*
 * Album controls
 *
 * A close button whose camera-iris closes as you scroll through the album, and
 * under it a film roll. Hovering (or tapping) the roll unrolls a strip with a
 * frame per photo; clicking a frame jumps to that photo.
 */

const closeBtn = document.createElement('button');
closeBtn.className = 'gallery-close';
closeBtn.setAttribute('aria-label', 'Close album');
closeBtn.innerHTML =
    '<svg viewBox="0 0 48 48" aria-hidden="true">' +
    '<path class="iris" d="" fill-rule="evenodd"/>' +
    '<path class="iris-seams" d=""/>' +
    '<path class="x" d="M18 18 L30 30 M30 18 L18 30"/></svg>';
closeBtn.addEventListener('click', closeAll);
document.body.appendChild(closeBtn);

const filmRoll = document.createElement('button');
filmRoll.className = 'film-roll';
filmRoll.setAttribute('aria-label', 'Show all photos');
filmRoll.innerHTML = '<span class="roll-body"></span><span class="roll-leader"></span>';
document.body.appendChild(filmRoll);

const filmStrip = document.createElement('div');
filmStrip.className = 'film-strip';
filmStrip.setAttribute('aria-label', 'Jump to photo');
document.body.appendChild(filmStrip);

const iris = closeBtn.querySelector('.iris');
const irisSeams = closeBtn.querySelector('.iris-seams');
let progressFrame = 0, lastIndex = -1, wasDone = false, filmHideTimer = 0;

// Camera iris: a filled ring of six blades around a hexagonal opening that
// shrinks and turns as p goes 0 → 1. Returns [blades, seams].
function irisPath(p) {
    const c = 24, R = 21, r = 16 - 10 * p, rot = (p * 40 - 90) * Math.PI / 180;
    const v = Array.from({ length: 6 }, (_, i) => {
        const a = rot + i * Math.PI / 3;
        return [c + r * Math.cos(a), c + r * Math.sin(a)];
    });
    const hex = 'M' + v.map(q => q[0].toFixed(2) + ' ' + q[1].toFixed(2)).join(' L') + ' Z';
    const rim = `M${c - R} ${c} A${R} ${R} 0 1 0 ${c + R} ${c} A${R} ${R} 0 1 0 ${c - R} ${c} Z`;
    let seams = '';
    for (let i = 0; i < 6; i++) {
        const [ax, ay] = v[i], [bx, by] = v[(i + 1) % 6];
        let dx = bx - ax, dy = by - ay; const len = Math.hypot(dx, dy); dx /= len; dy /= len;
        // from b, continue along the edge until the rim: |b + t·d - c| = R
        const ox = bx - c, oy = by - c, B = ox * dx + oy * dy;
        const t = -B + Math.sqrt(B * B - (ox * ox + oy * oy - R * R));
        seams += ` M${bx.toFixed(2)} ${by.toFixed(2)} L${(bx + t * dx).toFixed(2)} ${(by + t * dy).toFixed(2)}`;
    }
    return [rim + ' ' + hex, seams];
}

// Frames use small images from <trip>/frames/<file> (about 240px wide). If one
// is missing, the frame uses the album photo once that has loaded instead.
const frameFor = new WeakMap(); // album photo element -> its frame
function setFrameImage(f, url) {
    if (f.classList.contains('has-img')) return;
    f.style.backgroundImage = `url("${url}")`;
    f.classList.add('has-img');
}
function loadFrame(f) {
    if (f._requested) return;
    f._requested = true;
    const full = f._photo.dataset.bg;
    const small = full.replace(/\/([^/]+)$/, '/frames/$1');
    const probe = new Image();
    probe.onload = () => setFrameImage(f, small);
    probe.onerror = () => { if (f._photo.classList.contains('is-loaded')) setFrameImage(f, full); };
    probe.src = small;
}
// called by loadImage when an album photo finishes loading
function photoLoaded(el) {
    const f = frameFor.get(el);
    if (f) setFrameImage(f, el.dataset.bg);
}

function buildFilmStrip(album) {
    filmStrip.innerHTML = '';
    closeFilm();
    album.querySelectorAll('[data-bg]').forEach((el, i) => {
        const f = document.createElement('button');
        f.className = 'film-frame' + (el.classList.contains('album-image-portrait') ? ' portrait' : '');
        f.dataset.n = String(i + 1).padStart(2, '0');
        f.style.setProperty('--i', i);
        f.setAttribute('aria-label', `Photo ${i + 1}`);
        f._photo = el;
        frameFor.set(el, f);
        if (el.classList.contains('is-loaded')) setFrameImage(f, el.dataset.bg);
        f.addEventListener('click', () => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
        filmStrip.appendChild(f);
    });
    lastIndex = -1;
}

function openFilm() {
    clearTimeout(filmHideTimer);
    filmStrip.querySelectorAll('.film-frame').forEach(loadFrame);
    filmStrip.classList.add('open');
    filmRoll.classList.add('film-open');
    const cur = filmStrip.querySelector('.film-frame.on');
    if (cur) filmStrip.scrollTop = cur.offsetTop - filmStrip.clientHeight / 2 + cur.offsetHeight / 2;
}
function closeFilm(delay) {
    clearTimeout(filmHideTimer);
    filmHideTimer = setTimeout(() => {
        filmStrip.classList.remove('open');
        filmRoll.classList.remove('film-open');
    }, delay || 0);
}

// hover the roll (or the strip itself) to keep it open
[filmRoll, filmStrip].forEach(el => {
    el.addEventListener('mouseenter', openFilm);
    el.addEventListener('mouseleave', () => closeFilm(250));
});
// tap / click the roll: unroll, and on touch screens tap again to roll back up
filmRoll.addEventListener('click', () => {
    if (filmStrip.classList.contains('open') && window.matchMedia('(hover: none)').matches) closeFilm();
    else openFilm();
});
filmStrip.addEventListener('focusout', (e) => {
    if (!filmStrip.contains(e.relatedTarget) && e.relatedTarget !== filmRoll) closeFilm(250);
});

function updateProgress(album) {
    cancelAnimationFrame(progressFrame);
    progressFrame = requestAnimationFrame(() => {
        const max = album.scrollHeight - album.clientHeight;
        // snap to the ends: fractional scroll positions can stop a hair short
        let p = max > 0 ? album.scrollTop / max : 0;
        if (max - album.scrollTop < 2) p = 1;
        if (album.scrollTop < 2) p = 0;

        const [blades, seams] = irisPath(p);
        iris.setAttribute('d', blades);
        irisSeams.setAttribute('d', seams);
        document.documentElement.style.setProperty('--album-progress', p.toFixed(4));

        // outline the frame of the photo nearest the middle of the screen
        const photos = album.querySelectorAll('[data-bg]');
        const mid = window.innerHeight / 2;
        let best = 0, bestDist = Infinity;
        photos.forEach((el, i) => {
            const r = el.getBoundingClientRect();
            const dd = Math.abs(r.top + r.height / 2 - mid);
            if (dd < bestDist) { bestDist = dd; best = i; }
        });
        if (best !== lastIndex) {
            [...filmStrip.children].forEach((f, i) => f.classList.toggle('on', i === best));
            lastIndex = best;
        }

        // a little pop when you reach the end
        const done = p === 1;
        if (done && !wasDone) {
            closeBtn.classList.remove('done'); void closeBtn.offsetWidth; closeBtn.classList.add('done');
        }
        if (!done) closeBtn.classList.remove('done');
        wasDone = done;
    });
}

document.querySelectorAll('.album').forEach(album => {
    album.addEventListener('scroll', () => updateProgress(album), { passive: true });
    // clicking the black background (not a photo) closes
    album.addEventListener('click', (e) => {
        if (e.target === album || e.target.classList.contains('album-images')) closeAll();
    });
    // a quiet way out at the end of the album
    const end = document.createElement('button');
    end.className = 'album-end';
    end.textContent = 'Back to gallery';
    end.addEventListener('click', closeAll);
    album.appendChild(end);
});

/*
 * Image loading
 *
 * Albums are always in the page (just invisible) so we only start watching an
 * album's images once it is opened. Images are downloaded and decoded off-screen
 * first, then swapped in all at once, with a placeholder shown until then.
 */

// How far below the visible part of an open album to start downloading images.
const PREFETCH_MARGIN = '0px 0px 1200px 0px';
// How many images to start downloading when the visitor hovers/touches an album card.
const WARM_COUNT = 3;

function loadImage(el) {
    if (el.dataset.loaded) return;
    el.dataset.loaded = 'true';

    const url = el.getAttribute('data-bg');
    const img = new Image();
    img.decoding = 'async';
    img.src = url;

    const show = () => {
        el.style.backgroundImage = `url("${url}")`;
        el.classList.add('is-loaded');
        photoLoaded(el); // fill its film-strip frame, even while the strip is open
    };
    // decode() waits until the image is fully downloaded and ready to paint.
    img.decode().catch(() => {}).then(show);
}

const albumObservers = new Map();

function lazyLoadAlbum(album) {
    if (albumObservers.has(album.id)) return;

    // The album scrolls inside itself, so it has to be the observer's root
    // for the prefetch margin to apply.
    const observer = new IntersectionObserver((entries, obs) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                loadImage(entry.target);
                obs.unobserve(entry.target);
            }
        });
    }, { root: album, rootMargin: PREFETCH_MARGIN });

    album.querySelectorAll('[data-bg]').forEach(el => observer.observe(el));
    albumObservers.set(album.id, observer);
}

// Start fetching the first few photos of an album as soon as the visitor shows
// interest in its card, so they are ready (or close) by the time it opens.
document.querySelectorAll('.card[id^="card-"]').forEach(card => {
    const album = document.getElementById('album-' + card.id.slice('card-'.length));
    if (!album) return;

    const warm = () => {
        album.querySelectorAll('[data-bg]').forEach((el, i) => {
            if (i < WARM_COUNT) loadImage(el);
        });
    };
    ['pointerenter', 'focus', 'touchstart'].forEach(evt =>
        card.addEventListener(evt, warm, { once: true, passive: true })
    );
});

// Album cards show small thumbnails (<trip>/thumbs/<file>). If a thumbnail is
// missing, fall back to the full-size photo so the card is never blank.
document.querySelectorAll('.card-image[data-full]').forEach(el => {
    const thumb = el.style.backgroundImage.slice(4, -1).replace(/["']/g, '');
    const probe = new Image();
    probe.onerror = () => { el.style.backgroundImage = `url("${el.dataset.full}")`; };
    probe.src = thumb;
});
