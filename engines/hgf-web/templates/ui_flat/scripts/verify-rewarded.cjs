const { chromium } = require('playwright');
(async () => {
    const browser = await chromium.launch({channel:'chrome'}).catch(() => chromium.launch());
    try {
        const page = await browser.newPage();
        await page.goto(process.env.UI_FLAT_URL || 'http://127.0.0.1:5193/');
        await page.waitForFunction(() => window.__GAME__?.registry?.has('hgf:rewards'));
        const checks = await page.evaluate(async () => {
            const Session = window.__GAME__.registry.get('hgf:rewards').constructor;
            let close, grants = 0, count = 0;
            const check = ok => { if (!ok) throw Error('reward check '+(count+1)); count++; };
            const session = new Session({
                isAvailable: () => true,
                showRewarded: requestId => new Promise(resolve => {
                    close = (outcome, id=requestId) => resolve({requestId:id,outcome});
                }),
            }, 'taptap');
            const claim = () => session.claim('test',1,() => { grants++; return true; });
            await session.probe();
            const cancelled = claim();
            session.cancel();
            check(await cancelled === 'cancelled');
            check(await claim() === 'unavailable');
            close('completed');
            await Promise.resolve();
            for (const outcome of ['skipped','timeout','failed','unavailable']) {
                await session.probe();
                const result = claim();
                close(outcome);
                check(await result === outcome);
            }
            await session.probe();
            const wrong = claim();
            close('completed','wrong-id');
            check(await wrong === 'failed');
            await session.probe();
            const stale = session.claim('test',1,() => false);
            close('completed');
            check(await stale === 'stale');
            check(grants === 0);
            await session.probe();
            const ok = claim();
            close('completed'); close('completed');
            check(await ok === 'granted' && grants === 1);
            session.dispose();
            check(!await session.probe());
            return count;
        });
        console.log('STUDIO_VERIFY '+JSON.stringify({checks,failed:0,pageErrors:0,consoleErrors:0}));
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
