/** Substitut neutre de FingerprintJS : un identifiant aléatoire, différent à chaque chargement. */
(() => {
  const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const result = () => ({ visitorId: id(), confidence: { score: 0 }, components: {} });
  const agent = { get: async () => result() };
  function Fingerprint2() {}
  Fingerprint2.get = (a, b) => { const cb = typeof a === 'function' ? a : b; if (typeof cb === 'function') setTimeout(() => cb([]), 1); };
  Fingerprint2.getPromise = async () => [];
  Fingerprint2.x64hash128 = id;
  Fingerprint2.prototype.get = (cb) => setTimeout(() => cb(id(), []), 1);
  window.Fingerprint2 = Fingerprint2;
  window.FingerprintJS = { load: async () => agent, hashComponents: id };
})();
