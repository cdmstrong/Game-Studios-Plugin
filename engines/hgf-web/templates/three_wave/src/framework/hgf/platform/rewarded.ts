import { NoAds, RewardGate, type AdsPort, type AdOutcome } from './ads';
import { TapTapAds } from './providers/taptap';
import { LeyuanAds } from './providers/leyuan233';

type Provider = AdsPort & { probe?(): Promise<boolean>; dispose?(): void };
type Status = Exclude<AdOutcome, 'completed'> | 'granted' | 'stale' | 'cancelled';

/** One session per game. The domain is responsible for persisted eligibility and limits. */
export class RewardedSession {
    private readonly gate = new RewardGate();
    private sequence = 0;
    private ready = false;
    private probing?: Promise<boolean>;
    private pending?: AbortController;
    private closed = false;

    constructor(private readonly ads: Provider, readonly channel: 'off' | '233' | 'taptap') {}

    get busy() { return !!this.pending; }
    get available() { return !this.closed && !this.busy && this.ready && this.ads.isAvailable(); }

    async probe(): Promise<boolean> {
        if (this.closed || this.busy) return false;
        if (!this.probing) {
            this.ready = false;
            this.probing = Promise.resolve().then(() => this.closed ? false : this.ads.probe?.() ?? this.ads.isAvailable())
                .catch(() => false).finally(() => { this.probing = undefined; });
        }
        this.ready = await this.probing;
        return this.available;
    }

    cancel(): void { this.pending?.abort(); }
    dispose(): void {
        this.closed = true;
        this.cancel();
        this.ads.dispose?.();
    }

    async claim(slot: string, round: string | number, dispatch: () => boolean): Promise<Status> {
        if (!this.available) return 'unavailable';
        const requestId = [slot, round, Date.now(), ++this.sequence].join('-');
        const pending = this.pending = new AbortController();
        this.ready = false;
        const cancelled = new Promise<'cancelled'>(resolve =>
            pending.signal.addEventListener('abort', () => resolve('cancelled'), { once: true }));
        // Dismissing UI does not stop a host video. Keep the lock until its terminal callback.
        const playback = (async (): Promise<Status> => {
            try {
                const result = await this.ads.showRewarded(requestId);
                if (pending.signal.aborted) return 'cancelled';
                if (result.requestId !== requestId) return 'failed';
                if (result.outcome !== 'completed') return result.outcome;
                let applied = false;
                this.gate.claim(result, () => { applied = dispatch(); });
                return applied ? 'granted' : 'stale';
            } finally {
                this.pending = undefined;
                if (!this.closed) void this.probe();
            }
        })();
        return Promise.race([playback, cancelled]);
    }
}

/** Only read the selected channel. No host fallback and no purchase configuration. */
export function createRewardedSession(tagPrefix: string): RewardedSession {
    const read = (key: string) => document.querySelector<HTMLMetaElement>(
        'meta[name="' + tagPrefix + key + '"]')?.content.trim();
    switch (read('rewarded')) {
        case 'taptap': return new RewardedSession(new TapTapAds({
            portrait: read('tap-portrait'), landscape: read('tap-landscape'),
        }), 'taptap');
        case '233': return new RewardedSession(new LeyuanAds(), '233');
        default: return new RewardedSession(new NoAds(), 'off');
    }
}
