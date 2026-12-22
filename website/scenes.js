// Plays the home page's two scenes from the scroll position: each section is tall, its content stays
// pinned, and scrolling moves the scene forward or back. Without this file, or when the visitor asks for
// less motion, the sections show their finished state at normal height (see "Scroll scenes" in styles.css).
(function () {
  var MIN_HEIGHT_PX = 520; // on a shorter window a pinned scene would be cut off
  var SMOOTHING_MS = 70; // evens out the jumps of a mouse wheel
  var scenes = [].map.call(document.querySelectorAll('[data-scene]'), function (el) {
    var cues = [];
    ['in', 'out', 'slide'].forEach(function (kind) {
      el.querySelectorAll('[data-' + kind + ']').forEach(function (n) {
        var t = n.getAttribute('data-' + kind).split(' ').map(Number);
        cues.push({ el: n, kind: kind, from: t[0], to: t[1] });
      });
    });
    return { el: el, name: el.getAttribute('data-scene'), cues: cues, now: null };
  });
  if (!scenes.length) return;

  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  var root = document.documentElement;
  var playing = false, queued = false, lastMs = 0;

  function part(p, from, to) { return Math.min(1, Math.max(0, (p - from) / (to - from))); }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function mix(a, b, t) { return a + (b - a) * t; }

  function drawCue(c, p) {
    var t = smooth(part(p, c.from, c.to));
    var shown = c.kind === 'out' ? 1 - t : t;
    c.el.style.opacity = shown;
    c.el.style.visibility = shown > 0 ? 'visible' : 'hidden';
    if (c.kind === 'slide') c.el.style.transform = 'translateX(' + (1 - t) * -36 + 'px)';
  }

  // The control window: whole window, then the transcript, then what is on the projector.
  var win = document.querySelector('.listen-scene');
  var view = win && win.querySelector('.app-view'), ui = win && win.querySelector('.app-ui');
  var script = win && win.querySelector('.script'), live = win && win.querySelector('.live');
  var words = win ? win.querySelectorAll('.said-words span') : [];
  var level = win && win.querySelector('.lvl i');
  function camera(panel) {
    var w = view.clientWidth, h = view.clientHeight, W = ui.offsetWidth, H = ui.offsetHeight;
    var z = panel ? Math.min(w * 0.93 / panel.offsetWidth, h * 0.9 / panel.offsetHeight) : w / W;
    if (!panel) return { x: 0, y: 0, z: z };
    return {
      x: Math.min(0, Math.max(w - W * z, w / 2 - (panel.offsetLeft + panel.offsetWidth / 2) * z)),
      y: Math.min(0, Math.max(h - H * z, h / 2 - (panel.offsetTop + panel.offsetHeight / 2) * z)),
      z: z,
    };
  }
  // The church: starts with the slide filling the window, then pulls back until the whole projector shows.
  // All sizes are in the photo's own 1536 x 1024 pixels.
  var PHOTO = { w: 1536, h: 1024 }, SCREEN = { x: 165, y: 46, w: 1157, h: 668 };
  var SLIDE = { w: 1090, h: 580 }; // the part of the screen that is slide from edge to edge
  var APP_SHARE = 0.6; // the control window has the first 60% of the scene, the church the rest
  var HEADING_PX = 130, TOP_GAP_PX = 28; // kept free below (or, on upright screens, above) the projector
  var room = win && win.querySelector('.room'), cam = win && win.querySelector('.room-cam');
  function placeRoom(x, y, z) { cam.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')'; }
  function drawRoom(p) {
    var w = room.clientWidth, h = room.clientHeight;
    var upright = w / h < 1;
    var midX = SCREEN.x + SCREEN.w / 2, midY = SCREEN.y + SCREEN.h / 2;
    function left(zoom) { return Math.min(0, Math.max(w - PHOTO.w * zoom, w / 2 - midX * zoom)); } // never past the photo's edge
    var z, y, nearZ, nearY;
    if (upright) {
      z = w * 0.96 / SCREEN.w;
      y = Math.max(HEADING_PX, (h - PHOTO.h * z) / 2);
      nearZ = w / SLIDE.w;
      nearY = y;
    } else {
      z = Math.max(w / PHOTO.w, h / PHOTO.h, Math.min(w * 0.88 / SCREEN.w, (h - HEADING_PX) / SCREEN.h));
      y = Math.max(h - PHOTO.h * z, Math.min(0, TOP_GAP_PX - SCREEN.y * z));
      nearZ = Math.max(w / SLIDE.w, h / SLIDE.h);
      nearY = h / 2 - midY * nearZ;
    }
    var t = smooth(part(p, 0.6, 0.77));
    placeRoom(mix(left(nearZ), left(z), t), mix(nearY, y, t), mix(nearZ, z, t));
    room.classList.toggle('upright', upright);
    room.style.setProperty('--screen-bottom', (SCREEN.y + SCREEN.h) * z + y + 'px');
    room.style.setProperty('--photo-top', y + 'px');
  }
  function drawListen(whole) {
    drawRoom(whole);
    var p = Math.min(1, whole / APP_SHARE);
    words.forEach(function (w, i) { w.style.opacity = part(p, 0.2 + i * 0.024, 0.215 + i * 0.024); });
    level.style.transform = 'scaleX(' + (p > 0.5 ? 0.12 : 0.5 + 0.35 * Math.sin(p * 90)) + ')';
    if (ui.offsetWidth <= view.clientWidth) { ui.style.transform = ''; return; } // phone layout needs no camera
    var a = camera(null), b = camera(script), c = camera(live);
    var s = smooth(part(p, 0.06, 0.2)), t = smooth(part(p, 0.52, 0.64));
    ui.style.transform = 'translate(' + mix(mix(a.x, b.x, s), c.x, t) + 'px,' + mix(mix(a.y, b.y, s), c.y, t) + 'px) scale(' + mix(mix(a.z, b.z, s), c.z, t) + ')';
  }

  function draw(nowMs) {
    var ease = 1 - Math.exp(-Math.min(500, nowMs - lastMs) / SMOOTHING_MS);
    lastMs = nowMs;
    queued = false;
    if (!playing) return;
    var again = false;
    scenes.forEach(function (s) {
      var box = s.el.getBoundingClientRect(), vh = window.innerHeight;
      var goal = part(-box.top, 0, box.height - vh);
      if (s.now === null || box.bottom < 0 || box.top > vh) s.now = goal;
      else s.now += (goal - s.now) * ease;
      if (Math.abs(goal - s.now) < 0.0005) s.now = goal; else again = true;
      s.cues.forEach(function (c) { drawCue(c, s.now); });
      if (s.name === 'listen') drawListen(s.now);
    });
    if (again) queue();
  }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(draw); } }

  function setUp() {
    var play = !calm.matches && window.innerHeight >= MIN_HEIGHT_PX;
    if (play !== playing) {
      playing = play;
      root.classList.toggle('scenes-on', play);
      if (!play) {
        scenes.forEach(function (s) { s.now = null; s.cues.forEach(function (c) { c.el.removeAttribute('style'); }); });
        words.forEach(function (w) { w.removeAttribute('style'); });
        if (level) level.removeAttribute('style');
        if (room) room.classList.remove('upright');
      }
    }
    if (!playing && ui) ui.style.transform = ui.offsetWidth > view.clientWidth ? 'scale(' + view.clientWidth / ui.offsetWidth + ')' : '';
    if (!playing && room) placeRoom(0, 0, room.clientWidth / PHOTO.w);
    queue();
  }
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', setUp);
  if (calm.addEventListener) calm.addEventListener('change', setUp);
  setUp();
  // The pinned sections change the page's height, so go back to the section the link asked for.
  if (location.hash.length > 1) { var target = document.getElementById(location.hash.slice(1)); if (target) target.scrollIntoView({ behavior: 'instant' }); }
})();
