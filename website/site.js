(function () {
  var S = window.SITE || {};
  // Downloads and setup used to be sections of the home page. Links shared before then still work.
  var moved = { '#download': '/download', '#setup': '/install' }[location.hash];
  if (moved && location.pathname === '/') { location.replace(moved); return; }
  document.querySelectorAll('[data-dl]').forEach(function (a) {
    var url = S.downloads && S.downloads[a.getAttribute('data-dl')];
    if (url && url.charAt(0) !== '#') a.href = url;
    else { a.setAttribute('aria-disabled', 'true'); a.classList.add('soon'); a.href = '/download'; }
  });
  document.querySelectorAll('[data-version]').forEach(function (el) { el.textContent = S.version || ''; });
  document.querySelectorAll('[data-released]').forEach(function (el) { el.textContent = S.released || ''; });
  document.querySelectorAll('[data-donate]').forEach(function (a) {
    if (S.donate) { a.href = S.donate; a.target = '_blank'; a.rel = 'noopener'; }
    else { a.classList.add('soon'); a.removeAttribute('href'); a.textContent = 'Donations open soon'; }
  });
  document.querySelectorAll('[data-contact]').forEach(function (el) {
    if (S.contact) { var a = document.createElement('a'); a.href = S.contact; a.textContent = el.textContent; el.replaceWith(a); }
  });
  document.querySelectorAll('[data-repo],[data-repo-path]').forEach(function (a) {
    if (S.repo) a.href = S.repo + (a.getAttribute('data-repo-path') || '');
  });
  // Suggest the right installer.
  var ua = navigator.userAgent, pick = null;
  if (/Windows/.test(ua)) pick = 'windows';
  else if (/Macintosh|Mac OS X/.test(ua)) pick = 'macArm';
  if (pick) {
    var card = document.querySelector('[data-card="' + pick + '"]');
    if (card) card.classList.add('suggested');
  }
  // Contact page: hands the message to the visitor's own email app. Nothing is sent from the site.
  var form = document.getElementById('contact-form');
  if (form && S.email) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      location.href = 'mailto:' + S.email +
        '?subject=' + encodeURIComponent('Let’s Turn To: ' + form.elements.topic.value) +
        '&body=' + encodeURIComponent(form.elements.message.value.replace(/\r?\n/g, '\r\n'));
    });
  }
  // Releases page
  var list = document.getElementById('release-list');
  if (list) {
    var labels = { macArm: 'Mac (Apple silicon)', macIntel: 'Mac (Intel)', windows: 'Windows' };
    (window.RELEASES || []).forEach(function (r) {
      var art = document.createElement('article'); art.className = 'release'; art.id = 'v' + r.version;
      var head = document.createElement('div'); head.className = 'release-head';
      var h = document.createElement('h2'); h.textContent = 'Version ' + r.version; head.appendChild(h);
      var tag = document.createElement('span');
      if (r.upcoming) { tag.className = 'tag soon'; tag.textContent = 'Coming soon'; }
      else if (r.version === S.version) { tag.className = 'tag latest'; tag.textContent = 'Latest'; }
      if (tag.textContent) head.appendChild(tag);
      var d = document.createElement('p'); d.className = 'release-date'; d.textContent = r.date; head.appendChild(d);
      art.appendChild(head);
      var ul = document.createElement('ul'); ul.className = 'changes';
      (r.changes || []).forEach(function (c) {
        var li = document.createElement('li');
        var t = document.createElement('span'); t.className = 'ctype ' + c.type; t.textContent = { new: 'New', fix: 'Fixed', change: 'Changed' }[c.type] || c.type;
        var s = document.createElement('span'); s.textContent = c.text;
        li.appendChild(t); li.appendChild(s); ul.appendChild(li);
      });
      art.appendChild(ul);
      var dl = document.createElement('p'); dl.className = 'release-dl';
      var any = false;
      Object.keys(labels).forEach(function (k) {
        var u = r.downloads && r.downloads[k];
        if (!r.retired && u && u.charAt(0) !== '#') { var a = document.createElement('a'); a.href = u; a.textContent = labels[k]; dl.appendChild(a); any = true; }
      });
      if (r.retired) { dl.textContent = 'No longer offered. Please use the latest version.'; any = true; }
      if (!any) dl.textContent = r.upcoming ? 'Installers are on the way.' : 'Download links coming soon.';
      art.appendChild(dl);
      list.appendChild(art);
    });
  }
  var y = document.getElementById('year'); if (y) y.textContent = new Date().getFullYear();

  // Hero photo: scale the projected verse with the picture (drawn in the photo's 1536 px space).
  var scene = document.querySelector('.scene.photo');
  if (scene) {
    var fit = function () { scene.style.setProperty('--k', scene.clientWidth / 1536); };
    fit();
    if (window.ResizeObserver) new ResizeObserver(fit).observe(scene); else window.addEventListener('resize', fit);
    // Play the bubble, the spoken words and the verse once the bubble scrolls into view, not before.
    if (window.IntersectionObserver) {
      scene.classList.add('wait');
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { scene.classList.remove('wait'); io.disconnect(); }
      }, { threshold: 0, rootMargin: '0px' });
      io.observe(scene.querySelector('.say-bubble') || scene);
    }
  }
})();
