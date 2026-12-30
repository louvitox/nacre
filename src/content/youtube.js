/**
 * Garde-fou YouTube : si la lecture est refusée ou ne démarre pas, la protection s'efface.
 *
 * YouTube change souvent de méthode et peut verrouiller un compte. Mieux vaut alors une publicité
 * qu'un site inutilisable : le service worker autorise les publicités pour 24 h et recharge la page.
 */
(() => {
  if (globalThis.__nacreYoutube) return;
  globalThis.__nacreYoutube = true;

  const STALL_MS = 14000;
  const EVERY_MS = 1000;
  let last = { url: '', time: -1, since: 0 };

  const seen = (el) => Boolean(el?.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
  /** Écran « les bloqueurs de publicité ne sont pas autorisés » : reconnu à son lien d'aide, dans toutes les langues. */
  const refused = () => [...document.querySelectorAll('ytd-enforcement-message-view-model, #error-screen a[href*="answer/3037019"], .ytp-error a[href*="answer/3037019"]')].some(seen);

  function look() {
    if (!/^\/(watch|shorts\/)/.test(location.pathname) || document.hidden || !navigator.onLine) { last.since = 0; return false; }
    if (refused()) return true;
    const v = document.querySelector('#movie_player video, #shorts-player video, .html5-video-player video');
    // Une erreur affichée par YouTube (vidéo privée, supprimée…) n'est pas notre affaire.
    if (!v || v.paused || v.ended || v.readyState >= 3 || seen(document.querySelector('.ytp-error'))) { last.since = 0; return false; }
    const now = performance.now();
    if (last.url !== location.href || v.currentTime !== last.time || !last.since) { last = { url: location.href, time: v.currentTime, since: now }; return false; }
    return now - last.since > STALL_MS;
  }

  const timer = setInterval(() => {
    if (!look()) return;
    clearInterval(timer);
    chrome.runtime.sendMessage({ t: 'playbackBroken' }).catch(() => {});
  }, EVERY_MS);
})();
