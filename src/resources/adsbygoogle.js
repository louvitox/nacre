/** Substitut neutre d'AdSense. */
(() => {
  // Un emplacement traité par AdSense porte ces attributs et contient un cadre : certains sites le vérifient.
  let n = 0;
  const fill = () => document.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])').forEach((e) => {
    e.setAttribute('data-adsbygoogle-status', 'done');
    e.setAttribute('data-ad-status', 'filled');
    const f = document.createElement('iframe');
    f.id = `aswift_${n++}`;
    f.style.cssText = 'width:1px;height:1px;border:0;visibility:hidden';
    e.append(f);
  });
  window.adsbygoogle = { loaded: true, length: 0, push() { this.length++; fill(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill); else fill();
})();
