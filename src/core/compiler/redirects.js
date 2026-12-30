/**
 * Ressources neutres servies à la place d'un script ou d'un média bloqué.
 * Le fichier est toujours fourni par l'extension : une liste ne peut que choisir un nom dans cette table.
 */
const table = {
  'noop.js': ['noopjs', 'noop.js', 'blank-js', 'prebid-ads.js', 'prebid-ads', 'ampproject_v0.js', 'ampproject.org/v0.js', 'nobab.js', 'nobab2.js', 'chartbeat.js', 'static.chartbeat.com/chartbeat.js', 'scorecardresearch_beacon.js', 'scorecardresearch.com/beacon.js', 'amazon_ads.js', 'amazon-adsystem.com/aax2/amzn_ads.js', 'outbrain-widget.js', 'widgets.outbrain.com/outbrain.js', 'google-analytics_cx_api.js', 'google-analytics_inpage_linkid.js', 'hd-main.js', 'monkeybroker.js', 'sensors-analytics.js', 'adthrive_abd.js', 'popads.js', 'popads-dummy.js', 'nitropay_ads.js'],
  'empty.txt': ['empty', 'nooptext', 'noop.txt', 'blank-text', 'noop.json', 'noopjson'],
  'noop.html': ['noopframe', 'click2load.html', 'noop.html', 'blank-html'],
  'noop.css': ['noopcss', 'noop.css', 'blank-css'],
  '1x1.gif': ['1x1.gif', '1x1-transparent.gif', '1x1-transparent-gif'],
  '1x1.png': ['2x2.png', '2x2-transparent.png', '2x2-transparent-png', '3x2.png', '3x2-transparent.png', '32x32.png', '32x32-transparent.png', '32x32-transparent-png'],
  'noop.wav': ['noopmp3-0.1s', 'noop-0.1s.mp3', 'blank-mp3', 'noop-0.5s.mp3'],
  'vast.xml': ['noopvast-2.0', 'noopvast-3.0', 'noopvast-4.0', 'noop-vast2.xml', 'noop-vast3.xml', 'noop-vast4.xml'],
  'vmap.xml': ['noopvmap-1.0', 'noop-vmap1.xml', 'noop-vmap1.0.xml'],
  'analytics.js': ['google-analytics_analytics.js', 'google-analytics.com/analytics.js', 'google-analytics_ga.js', 'google-analytics.com/ga.js'],
  'tagmanager.js': ['googletagmanager_gtm.js', 'googletagmanager.com/gtm.js'],
  'gpt.js': ['googletagservices_gpt.js', 'googletagservices.com/gpt.js'],
  'adsbygoogle.js': ['googlesyndication_adsbygoogle.js', 'googlesyndication.com/adsbygoogle.js'],
  'ima.js': ['google-ima.js'],
  'apstag.js': ['amazon_apstag.js'],
  'fingerprint.js': ['fingerprint2.js', 'fingerprint3.js'],
};

export const REDIRECTS = Object.assign(Object.create(null),
  Object.fromEntries(Object.entries(table).flatMap(([file, names]) => names.map((n) => [n, file]))));
