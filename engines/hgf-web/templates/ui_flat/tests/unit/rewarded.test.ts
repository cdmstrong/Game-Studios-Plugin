import { describe, it, expect, vi, afterEach } from 'vitest';
import { TapTapAds } from '../../src/framework/hgf/platform/providers/taptap';
import { RewardedSession } from '../../src/framework/hgf/platform/rewarded';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('channel isolation', () => {
    it('never substitutes another orientation or a missing host', async () => {
        const create = vi.fn();
        vi.stubGlobal('window', {innerWidth:800,innerHeight:400,tap:{createRewardedVideoAd:create}});
        const ads = new TapTapAds({portrait:'fixture'});
        expect(await ads.probe()).toBe(false);
        expect(create).not.toHaveBeenCalled();
        vi.stubGlobal('window', {innerWidth:400,innerHeight:800});
        expect(await ads.probe()).toBe(false);
    });

    it('ignores expired instances and requires strict TapTap completion', async () => {
        vi.useFakeTimers();
        const callbacks: ((event: unknown) => void)[] = [];
        const createRewardedVideoAd = () => ({
            load: async () => {}, show: async () => {},
            onClose: (fn: (event: unknown) => void) => callbacks.push(fn),
        });
        vi.stubGlobal('window', {innerWidth:400,innerHeight:800,tap:{createRewardedVideoAd},setTimeout,clearTimeout});
        const ads = new TapTapAds({portrait:'fixture',timeoutMs:50});
        const first = ads.showRewarded('first');
        await vi.advanceTimersByTimeAsync(51);
        expect((await first).outcome).toBe('timeout');
        const second = ads.showRewarded('second');
        callbacks[0]({isEnded:true});
        callbacks[1]({completed:true,rewarded:true});
        expect((await second).outcome).toBe('skipped');
    });

    it('does not deliver after the scene shuts down', async () => {
        const session = new RewardedSession({ isAvailable: () => true,
            showRewarded: async requestId => ({requestId, outcome:'completed'}) }, '233');
        const grant = vi.fn();
        await session.probe();
        const pending = session.claim('retry',1,grant);
        session.dispose();
        expect(await pending).toBe('cancelled');
        expect(grant).not.toHaveBeenCalled();
    });
});
