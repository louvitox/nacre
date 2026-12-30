/** Global Privacy Control côté page, en complément de l'en-tête Sec-GPC. */
if (navigator.globalPrivacyControl !== true) {
  try {
    Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true, enumerable: true });
  } catch { /* déjà défini par le navigateur */ }
}
