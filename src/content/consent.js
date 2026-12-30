/**
 * Refus automatique des bannières de consentement.
 *
 * Pour les plateformes reconnues, le script clique sur leur propre bouton « refuser ». Il ne clique
 * jamais sur « accepter » : si aucun refus n'est proposé, la bannière est seulement masquée par les listes.
 */
(() => {
  if (globalThis.__nacreConsent) return;
  globalThis.__nacreConsent = true;

  /** [nom, présence de la bannière, étapes de refus]. Une étape préfixée de `?` est facultative. */
  const CMPS = [
    ['OneTrust', '#onetrust-banner-sdk', ['#onetrust-reject-all-handler']],
    ['OneTrust', '#onetrust-banner-sdk', ['#onetrust-pc-btn-handler', '.ot-pc-refuse-all-handler, .save-preference-btn-handler']],
    ['Didomi', '#didomi-popup, #didomi-host', ['#didomi-notice-disagree-button, .didomi-continue-without-agreeing']],
    ['Cookiebot', '#CybotCookiebotDialog', ['#CybotCookiebotDialogBodyButtonDecline, #CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll']],
    ['Axeptio', '#axeptio_overlay', ['#axeptio_btn_dismiss']],
    ['Tarteaucitron', '#tarteaucitronRoot #tarteaucitronAlertBig', ['#tarteaucitronAllDenied2']],
    ['Quantcast', '.qc-cmp2-container', ['.qc-cmp2-summary-buttons button[mode="secondary"]:nth-of-type(2), .qc-cmp2-header-links button, button.qc-cmp2-reject']],
    ['TrustArc', '#truste-consent-track', ['#truste-consent-required']],
    ['Usercentrics', '#usercentrics-root, #usercentrics-cmp-ui', ['[data-testid="uc-deny-all-button"], #deny']],
    ['CookieYes', '.cky-consent-container', ['.cky-btn-reject']],
    ['Complianz', '#cmplz-cookiebanner-container, .cmplz-cookiebanner', ['.cmplz-deny']],
    ['Klaro', '.klaro .cookie-notice, .klaro .cookie-modal', ['.klaro .cn-decline']],
    ['Osano', '.osano-cm-dialog', ['.osano-cm-denyAll, .osano-cm-deny']],
    ['Iubenda', '#iubenda-cs-banner', ['.iubenda-cs-reject-btn']],
    ['Borlabs', '#BorlabsCookieBox', ['[data-cookie-refuse], .brlbs-btn-accept-only-essential']],
    ['CookieFirst', '[data-cookiefirst-widget="banner"]', ['[data-cookiefirst-action="reject"]']],
    ['Termly', '#termly-code-snippet-support', ['[data-tid="banner-decline"]']],
    ['Cookie Script', '#cookiescript_injected', ['#cookiescript_reject']],
    ['Civic', '#ccc', ['#ccc-reject-settings, #ccc-notify-reject']],
    ['Moove', '#moove_gdpr_cookie_info_bar', ['.moove-gdpr-infobar-reject-btn']],
    ['CookieConsent', '#cc-main', ['#cc-main [data-role="necessary"]']],
    ['Insites', '.cc-window', ['.cc-window .cc-deny']],
    ['Sourcepoint', '.sp_choice_type_REJECT_ALL, .sp_choice_type_13', ['.sp_choice_type_REJECT_ALL, .sp_choice_type_13']],
    ['Google', 'form[action*="consent.google"], #CXQnmb', ['form[action*="consent.google"] button[aria-label*="reject" i], form[action*="consent.google"] button[aria-label*="refuser" i], #W0wltc']],
    ['YouTube', 'ytd-consent-bump-v2-lightbox', ['ytd-consent-bump-v2-lightbox .eom-buttons ytd-button-renderer:first-of-type button']],
    ['Funding Choices', '.fc-consent-root', ['.fc-cta-do-not-consent']],
    ['Fides', '#fides-banner', ['#fides-banner #fides-reject-all-button, .fides-reject-all-button']],
    ['Orejime', '.orejime-Notice', ['.orejime-Notice-declineButton, .orejime-Button--decline']],
    ['Shopify', '#shopify-pc__banner', ['#shopify-pc__banner__btn-decline']],
  ];

  /** Cherche aussi dans les racines fantômes ouvertes des hôtes connus. */
  const find = (sel) => {
    const direct = document.querySelector(sel);
    if (direct) return direct;
    for (const host of document.querySelectorAll('#usercentrics-root,#usercentrics-cmp-ui,#axeptio_overlay div')) {
      const el = host.shadowRoot?.querySelector(sel);
      if (el) return el;
    }
    return null;
  };
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

  let busy = false;
  let done = false;
  async function attempt() {
    if (busy || done) return;
    busy = true;
    try {
      for (const [name, banner, steps] of CMPS) {
        if (!find(banner) || !find(steps[0])) continue;
        let ok = true;
        for (const s of steps) {
          let el = null;
          for (let i = 0; i < 12 && !(el = find(s)); i++) await wait(150);
          if (!el) { ok = false; break; }
          el.click();
          await wait(120);
        }
        if (ok) {
          done = true;
          observer.disconnect();
          chrome.runtime.sendMessage({ t: 'consent', cmp: name }).catch(() => {});
          return;
        }
      }
    } finally { busy = false; }
  }

  let timer = 0;
  const observer = new MutationObserver(() => { timer ||= setTimeout(() => { timer = 0; attempt(); }, 250); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  attempt();
  // Une bannière apparaît en début de visite : inutile d'observer la page plus longtemps.
  setTimeout(() => observer.disconnect(), 15000);
})();
