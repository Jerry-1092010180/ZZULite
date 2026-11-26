import { ready, identity } from './auth';
import { readEnergy, queryMeter, EnergyCache, MeterKind } from './electricity';

export const COLLECTION_INTERVAL = 5 * 60000;
export interface CollectionState { enabled: boolean; foreground: boolean; running: boolean; nextAt: number; message: string }
interface Dependencies {
    ready(): Promise<void>; owner(): string; read(): EnergyCache | null; query(kind: MeterKind): Promise<unknown>;
    now(): number; setTimer(callback: () => void, delay: number): number; clearTimer(timer: number): void;
    enabled(): boolean;
}
export class EnergyCollector {
    private foreground = false;
    private timer = 0;
    private flight: Promise<void> | null = null;
    private attempts = new Map<string, number>();
    private listeners = new Set<() => void>();
    private holds = 0;
    state: CollectionState = { enabled: true, foreground: false, running: false, nextAt: 0, message: '' };
    constructor(private dependencies: Dependencies) {}
    subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
    private emit(): void { this.listeners.forEach(listener => { try { listener(); } catch (_) { /* One closed view must not stop collection. */ } }); }
    async start(): Promise<void> { this.foreground = true; this.state.foreground = true; await this.dependencies.ready(); if (this.foreground) await this.collect(); }
    stop(): void { this.foreground = false; this.dependencies.clearTimer(this.timer); this.timer = 0; this.state.foreground = false; this.state.nextAt = 0; this.emit(); }
    hold(): () => void {
        this.holds++; this.dependencies.clearTimer(this.timer); this.timer = 0; this.state.nextAt = 0; this.emit();
        let released = false;
        return () => { if (released) return; released = true; this.holds--; if (this.foreground) void this.collect(); };
    }
    private meters(): { kind: MeterKind; key: string; due: number }[] {
        const owner = this.dependencies.owner(), cache = this.dependencies.read();
        if (!owner || !cache || cache.account !== owner) return [];
        return (['lighting', 'ac'] as MeterKind[]).filter(kind => cache.meters[kind]).map(kind => {
            const room = cache.meters[kind]!.room, key = owner + ':' + kind + ':' + room;
            const last = cache.samples.filter(sample => sample.kind === kind && sample.room === room && sample.at <= this.dependencies.now()).reduce((at, sample) => Math.max(at, sample.at), 0);
            return { kind, key, due: Math.max(last, this.attempts.get(key) || 0) + COLLECTION_INTERVAL };
        });
    }
    private arm(): void {
        this.dependencies.clearTimer(this.timer); this.timer = 0;
        this.state.enabled = this.dependencies.enabled(); this.state.foreground = this.foreground;
        const meters = this.meters();
        this.state.nextAt = this.foreground && this.state.enabled && !this.holds && meters.length ? Math.max(this.dependencies.now(), Math.min(...meters.map(meter => meter.due))) : 0;
        if (this.foreground && this.state.enabled && !this.holds) this.timer = this.dependencies.setTimer(() => { void this.collect(); }, this.state.nextAt ? Math.max(50, this.state.nextAt - this.dependencies.now()) : COLLECTION_INTERVAL);
        this.emit();
    }
    collect(force = false): Promise<void> {
        if (this.flight) return this.flight;
        const enabled = this.dependencies.enabled(); this.state.enabled = enabled;
        if (!this.foreground || this.holds || (!enabled && !force)) { this.arm(); return Promise.resolve(); }
        const owner = this.dependencies.owner();
        const due = this.meters().filter(meter => force || meter.due <= this.dependencies.now());
        if (!due.length) { this.arm(); return Promise.resolve(); }
        this.dependencies.clearTimer(this.timer); this.timer = 0;
        this.state.running = true; this.state.message = ''; due.forEach(meter => this.attempts.set(meter.key, this.dependencies.now())); this.emit();
        this.flight = (async () => {
            const errors: string[] = [];
            await Promise.all(due.map(meter => this.dependencies.query(meter.kind).catch(error => { errors.push((meter.kind === 'lighting' ? '照明：' : '空调：') + (error instanceof Error ? error.message : '采集失败')); })));
            if (this.dependencies.owner() === owner) this.state.message = errors.join('\n');
        })().finally(() => { this.flight = null; this.state.running = false; this.arm(); });
        return this.flight;
    }
    replan(): void { this.arm(); }
}
const AUTO_KEY = 'zzu.energy.auto.v1';
export function automaticCollectionEnabled(): boolean { return wx.getStorageSync(AUTO_KEY) !== false; }
export const energyCollector = new EnergyCollector({ ready, owner: identity, read: readEnergy, query: queryMeter, now: Date.now, setTimer: (callback, delay) => setTimeout(callback, delay), clearTimer: timer => clearTimeout(timer), enabled: automaticCollectionEnabled });
export function setAutomaticCollection(enabled: boolean): void { wx.setStorageSync(AUTO_KEY, enabled); energyCollector.replan(); if (enabled) void energyCollector.collect(); }
