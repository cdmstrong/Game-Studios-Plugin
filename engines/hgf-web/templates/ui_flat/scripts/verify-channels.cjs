// Inject test hosts at the browser boundary only. Can also run against a served, unpacked ZIP.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const url = process.env.UI_FLAT_URL || 'http://127.0.0.1:5193/';
const build = process.env.HGF_TEST_BUILD;
(async () => {
    const browser = await chromium.launch({channel:'chrome'}).catch(() => chromium.launch());
    let checks = 0;
    const check = (a,b) => { assert.deepEqual(a,b); checks++; };
    const errors = [];
    try {
        const page = await browser.newPage({viewport:{width:844,height:390}});
        page.setDefaultTimeout(8000);
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', route => {
            const target = new URL(route.request().url());
            if (target.origin === new URL(url).origin) return route.continue();
            errors.push(target.host);
            return route.abort();
        });
        await page.addInitScript(() => {
            window.calls = {tap:[], support:0, show:0, grants:0};
            window.tap = {
                createRewardedVideoAd(opts) {
                    if (this !== window.tap) throw Error('detached method');
                    calls.tap.push(opts);
                    return {
                        onClose(cb) { window.closeAd = cb; },
                        async load() { calls.loaded = true; },
                        async show() { if (++calls.show === 1) throw Error('not ready'); },
                    };
                }
            };
            window.MetaH5Ad = {
                isAdSupport(type, cb) { calls.support++; cb({code:0,data:window.noFill ? 0 : 1}); },
                showAd(type, cb) { calls.show++; window.finishAd = cb; },
            };
        });
        async function open(channel) {
            if (!build) await page.route(url, async route => {
                const response = await route.fetch();
                const meta = '<meta name="hgf-rewarded" content="'+channel+'">' +
                    '<meta name="hgf-tap-landscape" content="wide">' +
                    '<meta name="hgf-tap-portrait" content="tall">';
                await route.fulfill({response, body:(await response.text()).replace('<head>', '<head>'+meta)});
            }, {times:1});
            await page.goto(url);
            await page.waitForFunction(() => window.__GAME__?.registry?.has('hgf:rewards'));
            check(await page.evaluate(() => {
                window.ads = window.__GAME__.registry.get('hgf:rewards');
                window.claim = () => ads.claim('slot', 1, () => { calls.grants++; return true; });
                return ads.channel;
            }), channel);
        }
        if (!build || build === 'off') {
            await open('off');
            check(await page.evaluate(() => claim()), 'unavailable');
            check(await page.evaluate(() => calls), {tap:[],support:0,show:0,grants:0});
        }
        if (!build || build === 'taptap') {
            await open('taptap');
            for (const [orientation,width,height,id] of [['landscape',844,390,'wide'],['portrait',390,844,'tall']]) {
                await page.setViewportSize({width,height});
                const expected = build ? await page.evaluate(o =>
                    document.querySelector('meta[name="hgf-tap-'+o+'"]')?.content,orientation) : id;
                check(await page.evaluate(() => ads.probe()), !!expected);
                if (!expected) continue;
                check(await page.evaluate(() => calls.tap.at(-1)), {orientation,adUnitId:expected});
                await page.evaluate(() => { window.result = claim(); });
                await page.waitForFunction(() => calls.show >= 2);
                check(await page.evaluate(() => calls.loaded), true);
                check(await page.evaluate(() => claim()), 'unavailable');
                check(await page.evaluate(() => {
                    const close = window.closeAd;
                    close({isEnded:true}); close({isEnded:true});
                    return result;
                }), 'granted');
            }
            check(await page.evaluate(() => calls.support), 0);
            check(await page.evaluate(() => calls.grants), await page.locator('meta[name^="hgf-tap-"]').count());
            await page.setViewportSize({width:844,height:390});
        }
        if (!build || build === '233') {
            await open('233');
            check(await page.evaluate(() => ads.probe()), true);
            await page.evaluate(() => { window.result = claim(); });
            await page.waitForFunction(() => window.finishAd);
            check(await page.evaluate(() => {
                window.noFill = true;
                for (const status of [0,3,4,4]) finishAd({code:0,data:{status}});
                return result;
            }), 'granted');
            check(await page.evaluate(() => ads.probe()), false);
            check(await page.evaluate(() => [calls.grants,calls.tap.length]),[1,0]);
        }
        assert.ok(checks > 0);
        check(errors, []);
        console.log('STUDIO_VERIFY '+JSON.stringify({checks, failed:0, pageErrors:0,consoleErrors:0}));
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
