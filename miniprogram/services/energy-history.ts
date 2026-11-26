import type { EnergyCache, MeterKind, Sample } from './electricity';
import { campusDate } from './schedule-cache';

export const HISTORY_PREFIX = 'zzu.energy.history.v1.';
const INDEX = HISTORY_PREFIX + 'index';
const RETENTION = 90 * 86400000;
interface Chunk { key: string; kind: MeterKind; room: string; day: string; count: number }
interface Index { account: string; chunks: Chunk[] }
type Pair = [number, number];
let notice = '';
function index(owner: string): Index {
    const value = wx.getStorageSync(INDEX) as Index;
    if (!value || value.account !== owner || !Array.isArray(value.chunks)) return { account: owner, chunks: [] };
    return { account: owner, chunks: value.chunks.filter(chunk => chunk && typeof chunk.key === 'string' && chunk.key.startsWith(HISTORY_PREFIX + 'samples.' + encodeURIComponent(owner) + '.') && (chunk.kind === 'lighting' || chunk.kind === 'ac') && typeof chunk.room === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(chunk.day) && Number.isFinite(chunk.count)) };
}
export function historyNotice(): string { return notice; }
export function clearEnergyHistory(): void {
    // Only our own prefix is eligible for deletion, even with corrupt metadata.
    const keys = wx.getStorageInfoSync().keys;
    keys.filter(key => key.startsWith(HISTORY_PREFIX)).forEach(key => wx.removeStorageSync(key));
    if (typeof wx.getFileSystemManager === 'function' && wx.env?.USER_DATA_PATH) {
        try { wx.getFileSystemManager().unlinkSync(wx.env.USER_DATA_PATH + '/zzulite-electricity-history.json'); } catch (_) { /* No generated backup to remove. */ }
    }
    notice = '';
}
function readPairs(chunk: Chunk): Pair[] {
    const value = wx.getStorageSync(chunk.key) as { kind: MeterKind; room: string; samples: Pair[] };
    if (!value || value.kind !== chunk.kind || value.room !== chunk.room || !Array.isArray(value.samples)) return [];
    return value.samples.filter(pair => Array.isArray(pair) && pair.length === 2 && Number.isFinite(pair[0]) && pair[0] > 0 && Number.isFinite(pair[1]));
}
export function saveEnergyHistory(owner: string, samples: Sample[], now = Date.now()): void {
    try {
        const previous = wx.getStorageSync(INDEX) as Index;
        if (previous?.account && previous.account !== owner) clearEnergyHistory();
        const manifest = index(owner), cutoff = campusDate(new Date(now - RETENTION));
        const groups = new Map<string, { chunk: Chunk; samples: Sample[] }>();
        for (const sample of samples) {
            if (!Number.isFinite(sample.at) || !Number.isFinite(sample.kwh) || sample.at < now - RETENTION || sample.at > now + 60000) continue;
            const day = campusDate(new Date(sample.at));
            const key = HISTORY_PREFIX + 'samples.' + encodeURIComponent(owner) + '.' + sample.kind + '.' + encodeURIComponent(sample.room) + '.' + day;
            const group = groups.get(key) || { chunk: { key, kind: sample.kind, room: sample.room, day, count: 0 }, samples: [] };
            group.samples.push(sample); groups.set(key, group);
        }
        for (const [key, group] of groups) {
            const minute = new Map<number, Pair>();
            // Daily chunks keep even a full day of minute-level readings well
            // below WeChat's per-key limit. Normal collection is every 5 min.
            [...readPairs(group.chunk), ...group.samples.map(sample => [sample.at, sample.kwh] as Pair)].sort((a, b) => a[0] - b[0]).forEach(pair => minute.set(Math.floor(pair[0] / 60000), pair));
            const pairs = Array.from(minute.values());
            wx.setStorageSync(key, { kind: group.chunk.kind, room: group.chunk.room, samples: pairs });
            const entry = { ...group.chunk, count: pairs.length };
            manifest.chunks = manifest.chunks.filter(chunk => chunk.key !== key).concat(entry);
        }
        const expired = manifest.chunks.filter(chunk => chunk.day < cutoff);
        manifest.chunks = manifest.chunks.filter(chunk => chunk.day >= cutoff);
        wx.setStorageSync(INDEX, manifest);
        expired.forEach(chunk => wx.removeStorageSync(chunk.key));
        notice = '';
    } catch (_) { notice = '部分历史未能写入本机，请检查微信存储空间并及时导出备份；最近读数仍保留在电量缓存中。'; }
}
export function energySamples(cache: EnergyCache, kind: MeterKind, since = Date.now() - RETENTION, now = Date.now()): Sample[] {
    const meter = cache.meters[kind]; if (!meter) return [];
    let archived: Sample[] = [];
    try {
        const earliest = campusDate(new Date(since));
        archived = index(cache.account).chunks.filter(chunk => chunk.kind === kind && chunk.room === meter.room && chunk.day >= earliest).flatMap(chunk => readPairs(chunk).map(pair => ({ kind, room: meter.room, at: pair[0], kwh: pair[1] })));
    } catch (_) { notice = '部分本机历史无法读取，已保留可读取的最近记录。'; }
    const minute = new Map<number, Sample>();
    [...archived, ...cache.samples.filter(sample => sample.kind === kind && sample.room === meter.room)].filter(sample => sample.at >= since && sample.at <= now && Number.isFinite(sample.kwh)).sort((a, b) => a.at - b.at).forEach(sample => minute.set(Math.floor(sample.at / 60000), sample));
    return Array.from(minute.values());
}
export function energyHistoryCount(cache: EnergyCache): number {
    return (['lighting', 'ac'] as MeterKind[]).reduce((count, kind) => count + energySamples(cache, kind).length, 0);
}
export function exportEnergyHistory(cache: EnergyCache): string {
    const meters = (['lighting', 'ac'] as MeterKind[]).filter(kind => cache.meters[kind]).map(kind => ({ kind, name: cache.meters[kind]!.name, room: cache.meters[kind]!.room, samples: energySamples(cache, kind).map(sample => ({ timestamp: sample.at / 1000, quantity: sample.kwh })) }));
    return JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), meters });
}
