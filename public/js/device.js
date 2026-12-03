// What kind of browser the page is running in, where that changes what the page should offer.
// Pure: the functions take the user-agent string, so the Node tests can call them.

// Apps that show links in a browser of their own (an embedded web view). Google refuses to sign
// anyone in from those ("disallowed_useragent"), so the page warns before trying. Apps that hand the
// link to the phone's real browser (Chrome Custom Tabs, Safari's in-app view) are indistinguishable
// from that browser and work, which is why they are not here.
const IN_APP = [
  ['Instagram', /Instagram/i],
  ['Facebook', /FBAN|FBAV|FB_IAB|FBIOS/],
  ['TikTok', /musical_ly|BytedanceWebview|TikTok/i],
  ['LinkedIn', /LinkedInApp/i],
  ['Snapchat', /Snapchat/i],
  ['X', /Twitter for/i],
  ['LINE', /\bLine\//],
  ['WeChat', /MicroMessenger/i],
];

/**
 * The name of the app whose embedded browser this user agent belongs to, 'app' for an Android web
 * view of an app not in the list, or '' for a normal browser.
 */
export function inAppBrowser(userAgent) {
  const ua = String(userAgent || '');
  for (const [name, pattern] of IN_APP) if (pattern.test(ua)) return name;
  return /; wv\)/.test(ua) ? 'app' : ''; // how Android's WebView marks itself
}
