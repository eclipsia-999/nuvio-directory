(function () {
  var pref = 'auto';
  try {
    var saved = localStorage.getItem('nuvio-theme');
    if (saved === 'light' || saved === 'dark' || saved === 'auto') pref = saved;
  } catch (e) {}
  var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.themePref = pref;
  document.documentElement.dataset.theme = pref === 'auto' ? (dark ? 'dark' : 'light') : pref;
})();
