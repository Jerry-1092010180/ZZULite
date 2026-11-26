import type { Sample } from './electricity';
import { campusDate } from './schedule-cache';
export type TrendRange = 'hour' | 'day' | 'week' | 'month';
export interface TrendPoint { at: number; kwh: number; segment: number; increase: boolean }
export interface TrendModel { points: TrendPoint[]; start: number; end: number; lower: number; upper: number; count: number; decrease: number; first: number; last: number }
export function trendStart(range: TrendRange, now = Date.now()): number {
    if (range === 'month') {
        const date = new Date(now + 8 * 3600000), day = date.getUTCDate();
        date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() - 1);
        const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
        date.setUTCDate(Math.min(day, last)); return date.getTime() - 8 * 3600000;
    }
    return now - ({ hour: 3600000, day: 86400000, week: 7 * 86400000 })[range];
}
export function trendLabel(at: number, range: TrendRange): string {
    if (range === 'week' || range === 'month') return campusDate(new Date(at)).slice(5).replace('-', '/');
    const d = new Date(at + 8 * 3600000);return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
}
export function energyTrend(samples: Sample[], range: TrendRange, now = Date.now()): TrendModel {
    const start = trendStart(range, now), gap = 20 * 60000;
    const unique = new Map<number, Sample>();
    samples.filter(sample => Number.isFinite(sample.at) && Number.isFinite(sample.kwh) && sample.at >= start && sample.at <= now).forEach(sample => unique.set(sample.at, sample));
    const visible = Array.from(unique.values()).sort((a, b) => a.at - b.at);
    let segment = 0, decrease = 0;
    const all = visible.map((sample, index) => {
        const previous = visible[index - 1], increase = !!previous && sample.kwh - previous.kwh > 0.001;
        if (previous && (sample.at - previous.at > gap || increase)) segment++;
        if (previous && sample.at > previous.at && sample.at - previous.at <= gap) decrease += Math.max(0, previous.kwh - sample.kwh);
        return { at: sample.at, kwh: sample.kwh, segment, increase };
    });
    const low = visible.length ? Math.min(...visible.map(sample => sample.kwh)) : 0, high = visible.length ? Math.max(...visible.map(sample => sample.kwh)) : 1;
    const pad = Math.max(0.5, (high - low) * 0.15), lower = low >= 0 ? Math.max(0, low - pad) : low - pad;
    return { points: all, start, end: now, lower, upper: Math.max(lower + 1, high + pad), count: visible.length, decrease, first: visible[0]?.at || 0, last: visible[visible.length - 1]?.at || 0 };
}
