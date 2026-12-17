import type { AdOutcome, AdResult, AdsPort } from '../ads';

type Orientation = 'portrait' | 'landscape';
type Video = {
    load(): Promise<unknown>;
    show(): Promise<unknown>;
    onClose(callback: (event?: { isEnded?: boolean }) => void): void;
    destroy?(): void;
};
type Tap = {
    createRewardedVideoAd(options: { adUnitId: string; orientation: Orientation }): Video | null;
};
export type TapTapAdsOptions = {
    /** Legacy callers with a single unqualified placement. New games use directional IDs. */
    adUnitId?: string;
    portrait?: string;
    landscape?: string;
    timeoutMs?: number;
};

export class TapTapAds implements AdsPort {
    private active?: { video: Video; orientation: Orientation; sdk: Tap };
    private finish?: (result: AdOutcome) => void;

    constructor(private readonly options: TapTapAdsOptions) {}

    private placement() {
        if (typeof window === 'undefined' || !(window.innerWidth > 0 && window.innerHeight > 0)) return;
        const sdk = (window as Window & { tap?: Tap }).tap;
        if (typeof sdk?.createRewardedVideoAd !== 'function') return;
        const orientation: Orientation = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
        const directional = this.options.portrait !== undefined || this.options.landscape !== undefined;
        const adUnitId = (directional ? this.options[orientation] : this.options.adUnitId)?.trim();
        if (adUnitId) return { sdk, orientation, adUnitId };
    }

    isAvailable(): boolean {
        const p = this.placement();
        return !!p && !this.finish && (!this.active ||
            (this.active.orientation === p.orientation && this.active.sdk === p.sdk));
    }

    private retire(): void {
        const previous = this.active;
        this.active = undefined;
        try { previous?.video.destroy?.(); } catch { /* already closed by host */ }
    }

    dispose(): void {
        this.finish?.('skipped');
        this.retire();
    }

    private prepare(): boolean {
        if (this.finish) return false;
        const p = this.placement();
        if (!p) { this.retire(); return false; }
        const { sdk, orientation, adUnitId } = p;
        if (this.active?.sdk === sdk && this.active.orientation === orientation) return true;
        this.retire();
        try {
            const video = sdk.createRewardedVideoAd({ adUnitId, orientation });
            if (!video?.show || !video.load || !video.onClose) return false;
            const instance = { video, orientation, sdk };
            video.onClose(event => {
                if (this.active === instance) this.finish?.(event?.isEnded === true ? 'completed' : 'skipped');
            });
            this.active = instance;
            return true;
        } catch { return false; }
    }

    async probe(): Promise<boolean> { return this.prepare(); }

    async showRewarded(requestId: string): Promise<AdResult> {
        if (!this.prepare() || !this.active) return { requestId, outcome: 'unavailable' };
        const { video } = this.active;
        const outcome = await new Promise<AdOutcome>(resolve => {
            const done = (result: AdOutcome) => {
                if (this.finish !== done) return;
                this.finish = undefined;
                window.clearTimeout(timer);
                // A late close belongs to this instance, never to the next request.
                this.retire();
                resolve(result);
            };
            const timer = window.setTimeout(() => done('timeout'), this.options.timeoutMs ?? 180_000);
            this.finish = done;
            void (async () => {
                try { await video.show(); }
                catch {
                    if (this.finish !== done) return;
                    await video.load();
                    if (this.finish === done) await video.show();
                }
            })().catch(() => done('failed'));
        });
        return { requestId, outcome };
    }
}
