// Edit these links in one place. Every page reads them.
window.SITE = {
  // Version, date and download links come from releases.js (the newest published release).
  donate: 'https://ko-fi.com/letsturnto', // e.g. https://ko-fi.com/yourname. Leave empty to show "coming soon".
  contact: '/contact', // where every "Contact" link goes
  email: 'support@letsturnto.com', // also written in contact.html, for browsers without JavaScript
  repo: 'https://github.com/billyhdev/lets-turn-to', // shown in the footer for developers
};

(function () {
  var all = window.RELEASES || [];
  var latest = all.filter(function (r) { return !r.upcoming; })[0] || all[0] || {};
  window.SITE.version = latest.version;
  window.SITE.released = latest.date;
  window.SITE.downloads = latest.downloads || {};
})();
