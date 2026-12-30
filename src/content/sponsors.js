/**
 * Saute les passages sponsorisés des vidéos YouTube.
 * Les horaires viennent du service worker ; ce script n'interroge aucun serveur.
 */
(() => {
  if (globalThis.__nacreSponsors) return;
  globalThis.__nacreSponsors = true;

  let video = { id: '', list: [], labels: {} };

  const currentId = () => {
    const id = location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : location.pathname.match(/^\/(?:embed|live)\/([\w-]{11})/)?.[1];
    return /^[\w-]{11}$/.test(id ?? '') ? id : '';
  };

  async function load(id) {
    video = { id, list: [], labels: {} };
    const r = await chrome.runtime.sendMessage({ t: 'segments', id }).catch(() => null);
    if (video.id === id && r?.data) video = { id, list: r.data.list.map((s) => ({ ...s, done: false })), labels: r.data.labels };
  }

  let toast = null;
  let timer = 0;
  /** Message bref avec retour en arrière. Racine fermée : la page ne peut ni le lire ni le modifier. */
  function tell(player, text, undo) {
    toast?.remove();
    clearTimeout(timer);
    toast = document.createElement('div');
    toast.style.cssText = 'position:absolute;right:16px;bottom:76px;z-index:60';
    const root = toast.attachShadow({ mode: 'closed' });
    const css = document.createElement('style');
    css.textContent = `div{display:flex;align-items:center;gap:14px;padding:10px 10px 10px 16px;border-radius:14px;background:rgba(28,28,30,.92);color:#fff;font:500 14px/1.3 system-ui,sans-serif}
button{padding:6px 12px;border:0;border-radius:9px;background:rgba(255,255,255,.16);color:inherit;font:inherit;cursor:pointer}button:hover{background:rgba(255,255,255,.26)}button:focus-visible{outline:2px solid #fff}`;
    const box = document.createElement('div');
    box.setAttribute('role', 'status');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = video.labels.undo;
    button.addEventListener('click', (e) => { e.stopPropagation(); undo(); toast.remove(); });
    box.append(text, button);
    root.append(css, box);
    player.append(toast);
    timer = setTimeout(() => toast.remove(), 6000);
  }

  function look(v) {
    const player = v.closest('.html5-video-player');
    const id = currentId();
    if (!player || !id || (!v.closest('#movie_player') && !location.pathname.startsWith('/embed/'))) return;
    if (id !== video.id) return void load(id);
    if (player.classList.contains('ad-showing') || !Number.isFinite(v.duration)) return;
    // L'adresse change avant la vidéo : ne rien sauter tant que la page montre encore la précédente.
    const shown = document.querySelector('ytd-watch-flexy[video-id]')?.getAttribute('video-id');
    if (shown && shown !== id && location.pathname === '/watch') return;
    const at = v.currentTime;
    const s = video.list.find((x) => !x.done && at >= x.start - 0.05 && at < x.end - 0.5);
    // Durée différente : la vidéo a été remontée depuis, ces horaires ne valent plus.
    if (!s || (s.duration && Math.abs(s.duration - v.duration) > 2)) return;
    s.done = true; // une seule fois : revenir en arrière permet de regarder le passage
    v.currentTime = Math.min(s.end, v.duration);
    const seconds = Math.max(1, Math.round(s.end - at));
    tell(player, video.labels.skipped.replace('$1', seconds), () => { v.currentTime = s.start; });
    chrome.runtime.sendMessage({ t: 'sponsorSkipped' }).catch(() => {});
  }

  // Ces événements ne remontent pas, mais la phase de capture les voit tous, quel que soit le lecteur.
  for (const type of ['timeupdate', 'playing', 'seeked']) {
    document.addEventListener(type, (e) => { if (e.target instanceof HTMLVideoElement) look(e.target); }, true);
  }
})();
