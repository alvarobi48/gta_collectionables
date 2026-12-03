// The parts of the photo pipeline that need no browser: sizes, and spotting an app's embedded browser.
// (Decoding and encoding need a canvas; they are exercised in the browser, see CLAUDE.md.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inAppBrowser } from '../public/js/device.js';
import { fitWithin } from '../public/js/images.js';

test('a photo is shrunk to fit, keeping its shape, and never enlarged', () => {
  assert.deepEqual(fitWithin(4032, 3024, 1600), { width: 1600, height: 1200 }); // a 12 MP phone photo
  assert.deepEqual(fitWithin(3024, 4032, 1600), { width: 1200, height: 1600 }); // the same, upright
  assert.deepEqual(fitWithin(8064, 6048, 1024), { width: 1024, height: 768 }); // 48 MP, smallest step
  assert.deepEqual(fitWithin(800, 600, 1600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(5000, 2, 1600), { width: 1600, height: 1 }, 'a sliver keeps at least one pixel');
});

test('embedded browsers that block Google sign-in are recognised, real browsers are not', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  assert.equal(inAppBrowser(`${iphone} Mobile/15E148 Instagram 350.0.0.20.100 (iPhone15,2; iOS 18_0)`), 'Instagram');
  assert.equal(inAppBrowser(`${iphone} Mobile/21A329 [FBAN/FBIOS;FBAV/480.0.0;FBBV/1]`), 'Facebook');
  assert.equal(
    inAppBrowser(
      'Mozilla/5.0 (Linux; Android 14; SM-S911B Build/UP1A; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 musical_ly_2023 BytedanceWebview',
    ),
    'TikTok',
  );
  assert.equal(
    inAppBrowser(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36',
    ),
    'app',
  );
  // Safari, Chrome for Android (also what a Custom Tab looks like), desktop Chrome
  assert.equal(inAppBrowser(`${iphone} Version/18.0 Mobile/15E148 Safari/604.1`), '');
  assert.equal(inAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'), '');
  assert.equal(inAppBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'), '');
  assert.equal(inAppBrowser(undefined), '');
});
