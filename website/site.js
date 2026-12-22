(function () {
  var S = window.SITE || {};
  document.querySelectorAll('[data-dl]').forEach(function (a) {
    var url = S.downloads && S.downloads[a.getAttribute('data-dl')];
    if (url && url !== '#download') a.href = url;
    else { a.setAttribute('aria-disabled', 'true'); a.classList.add('soon'); a.href = '#download'; }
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
  // Suggest the right installer.
  var ua = navigator.userAgent, pick = null;
  if (/Windows/.test(ua)) pick = 'windows';
  else if (/Macintosh|Mac OS X/.test(ua)) pick = 'macArm';
  if (pick) {
    var card = document.querySelector('[data-card="' + pick + '"]');
    if (card) card.classList.add('suggested');
  }
  var y = document.getElementById('year'); if (y) y.textContent = new Date().getFullYear();
})();
