// Download buttons link straight to the newest installer (every release also has Dismantle-setup.exe,
// and releases/latest/download/<name> always points to it). After a click, a short note explains what
// Windows may show, because the app is not signed with a paid certificate yet.
(function () {
  'use strict';
  var links = document.querySelectorAll('[data-download]');
  Array.prototype.forEach.call(links, function (a) {
    a.addEventListener('click', function () {
      var section = a.closest('.wrap');
      var note = section && section.querySelector('[data-download-note]');
      if (note) note.hidden = false;
    });
  });
})();
