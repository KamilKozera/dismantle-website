// Download buttons: the newest installer straight from GitHub Releases, without opening a GitHub page.
// The link in the HTML points to the releases page, so it still works without JavaScript or when the
// GitHub API cannot be reached. The API answer is kept for an hour in sessionStorage.
(function () {
  'use strict';
  var API = 'https://api.github.com/repos/KamilKozera/dismantle/releases/latest';
  var KEY = 'dismantle-latest-download';
  var links = Array.prototype.slice.call(document.querySelectorAll('[data-download]'));
  if (!links.length) return;

  function apply(info) {
    if (!info || !info.url) return;
    links.forEach(function (a) {
      a.href = info.url;
      a.setAttribute('data-version', info.version || '');
    });
  }

  function pick(release) {
    var assets = (release && release.assets) || [];
    for (var i = 0; i < assets.length; i++) {
      if (/setup\.exe$/i.test(assets[i].name)) {
        return { url: assets[i].browser_download_url, version: release.tag_name, at: Date.now() };
      }
    }
    return null;
  }

  var cached = null;
  try { cached = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { cached = null; }
  if (cached && Date.now() - cached.at < 3600 * 1000) {
    apply(cached);
  } else if (window.fetch) {
    fetch(API, { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (release) {
        var info = pick(release);
        if (!info) return;
        try { sessionStorage.setItem(KEY, JSON.stringify(info)); } catch (e) { /* private mode: no cache */ }
        apply(info);
      })
      .catch(function () { /* offline or rate-limited: the releases page link stays */ });
  }

  // After a click: a short note on what Windows may show (the app is not signed yet).
  links.forEach(function (a) {
    a.addEventListener('click', function () {
      var section = a.closest('.wrap');
      var note = section && section.querySelector('[data-download-note]');
      if (note) note.hidden = false;
    });
  });
})();
