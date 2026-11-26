import { pageSharing, enablePageSharing } from '../../services/page-share';
import { identity, ready } from '../../services/auth';
import { MeterKind, EnergyCache, LocationLevel, readEnergy, locations, queryMeter, canonicalLevel } from '../../services/electricity';
import { syncLabel } from '../../services/schedule-cache';
import { energyCollector, setAutomaticCollection } from '../../services/energy-collector';
import { energySamples, energyHistoryCount, exportEnergyHistory, historyNotice, saveEnergyHistory } from '../../services/energy-history';
import { energyTrend, trendStart, TrendRange } from '../../services/energy-trend';
Page({
    ...pageSharing('electricity'),

    data: { logged: false, busy: false, refreshing: false, collecting: false, autoEnabled: true, nextCollection: '', storageNotice: '', historyCount: 0, exporting: false, trendKind: 'lighting' as MeterKind, trendRange: 'day' as TrendRange, ranges: [{ value: 'hour', label: '小时' }, { value: 'day', label: '天' }, { value: 'week', label: '周' }, { value: 'month', label: '月' }], trendModel: energyTrend([], 'day'), trendValue: '—', trendTime: '', trendDecrease: '0.00', error: '', meters: [] as { kind: MeterKind; label: string; name: string; value: string; time: string; selected: boolean }[], history: [] as { id: string; label: string; time: string; value: string }[], picking: false, pickerLabel: '', nodes: [] as { id: string; name: string }[], index: 0, trail: '', pickerError: '' },
    _kind: 'lighting' as MeterKind, _scope: {} as Record<string, string>, _level: null as LocationLevel | null, _trail: [] as string[], _request: 0, _visible: false,
    _unsubscribe: null as (() => void) | null, _chartClock: 0,
    onShow() { enablePageSharing(true);this._visible = true;if (this._unsubscribe) this._unsubscribe();this._unsubscribe = energyCollector.subscribe(() => { if (this._visible) this.render(); });this.render();clearInterval(this._chartClock);this._chartClock = setInterval(() => this.renderTrend(), 60000);ready().then(() => { if (!this._visible) return;this.setData({ logged: !!identity() });const cache = readEnergy();if (cache && (!identity() || cache.account === identity())) saveEnergyHistory(cache.account, cache.samples);this.render();void energyCollector.collect(); }); },
    onHide() { this._visible = false;this._request++;clearInterval(this._chartClock);if (this._unsubscribe) this._unsubscribe();this._unsubscribe = null;this.setData({ busy: false, picking: false, refreshing: false }); },
    onUnload() { this.onHide(); },
    login() { wx.navigateTo({ url: '/pages/login/login' }); },
    rechargeCard() { wx.navigateTo({ url: '/pages/card-recharge/card-recharge' }); },
    payBalance(event: WechatMiniprogram.TouchEvent) { const kind = event.currentTarget.dataset.kind;if (kind === 'lighting' || kind === 'ac') wx.navigateTo({ url: '/pages/electricity-recharge/electricity-recharge?kind=' + kind }); },
    render() {
        const stored = readEnergy(), account = identity();
        const cache: EnergyCache | null = stored && (!account || stored.account === account) ? stored : null;
        const kinds: MeterKind[] = ['lighting', 'ac'];
        const meters = kinds.map(kind => { const meter = cache && cache.meters[kind]; const samples = cache ? cache.samples.filter(s => s.kind === kind && meter && s.room === meter.room) : []; const last = samples[samples.length - 1]; return { kind, label: kind === 'lighting' ? '照明电表' : '空调电表', name: meter ? meter.name : '尚未选择电表', value: last ? last.kwh.toFixed(2) : '—', time: last ? syncLabel(last.at) : '', selected: !!meter }; });
        const history = cache ? cache.samples.filter(s => cache.meters[s.kind] && cache.meters[s.kind]!.room === s.room).slice(-20).reverse().map((s, i) => ({ id: String(i), label: s.kind === 'lighting' ? '照明' : '空调', time: syncLabel(s.at), value: s.kwh.toFixed(2) })) : [];
        const collector = energyCollector.state;
        this.setData({ meters, history, logged: !!account, collecting: collector.running, autoEnabled: collector.enabled, nextCollection: collector.nextAt ? syncLabel(collector.nextAt) : '', error: collector.message, storageNotice: historyNotice(), historyCount: cache ? energyHistoryCount(cache) : 0 });this.renderTrend();
    },
    renderTrend() {
        const cache = readEnergy(), owner = identity(), now = Date.now();
        const samples = cache && (!owner || cache.account === owner) ? energySamples(cache, this.data.trendKind, trendStart(this.data.trendRange, now), now) : [];
        const model = energyTrend(samples, this.data.trendRange, now), last = samples[samples.length - 1];
        this.setData({ trendModel: model, trendValue: last ? last.kwh.toFixed(2) : '—', trendTime: last ? syncLabel(last.at) : '', trendDecrease: model.decrease.toFixed(2) });
    },
    chooseTrendMeter(event: WechatMiniprogram.TouchEvent) { const kind = event.currentTarget.dataset.kind;if (kind === 'lighting' || kind === 'ac') { this.setData({ trendKind: kind });this.renderTrend(); } },
    chooseRange(event: WechatMiniprogram.TouchEvent) { const range = event.currentTarget.dataset.range as TrendRange;if (['hour', 'day', 'week', 'month'].includes(range)) { this.setData({ trendRange: range });this.renderTrend(); } },
    selectPoint(event: WechatMiniprogram.CustomEvent<{ at: number }>) { const point = this.data.trendModel.points.find(item => item.at === event.detail.at);if (point) this.setData({ trendValue: point.kwh.toFixed(2), trendTime: syncLabel(point.at) }); },
    toggleCollection(event: WechatMiniprogram.SwitchChange) { setAutomaticCollection(event.detail.value);this.render(); },
    async exportHistory() {
        const cache = readEnergy();if (!cache || this.data.exporting) return;
        const owner = identity();if (owner && cache.account !== owner) return;
        this.setData({ exporting: true });
        try {
            const filePath = wx.env.USER_DATA_PATH + '/zzulite-electricity-history.json', content = exportEnergyHistory(cache);
            await new Promise<void>((resolve, reject) => wx.getFileSystemManager().writeFile({ filePath, data: content, encoding: 'utf8', success: () => resolve(), fail: reject }));
            const sharing = wx as typeof wx & { shareFileMessage?: (options: { filePath: string; fileName: string; success(): void; fail(error: unknown): void }) => void };
            if (!sharing.shareFileMessage) throw new Error('当前微信不支持文件导出，请升级微信');
            await new Promise<void>((resolve, reject) => sharing.shareFileMessage!({ filePath, fileName: '郑大轻享-电量历史.json', success: () => resolve(), fail: reject }));
        } catch (_) { if (this._visible) this.setData({ storageNotice: '备份未完成保存／发送。可重新导出；原本机历史不会删除。' }); }
        finally { if (this._visible) this.setData({ exporting: false }); }
    },
    async refresh() {
        if (this.data.busy || this.data.refreshing || this.data.collecting || this.data.picking) return;
        const attempt = this._request;
        this.setData({ refreshing: true, error: '' });
        try {
            await ready();
            if (!this._visible || attempt !== this._request) return;
            const owner = identity(), cache = readEnergy();
            this.setData({ logged: !!owner });
            if (!owner) { this.setData({ error: '暂时无法在线刷新，最近读数和历史仍保留。需要更新时请主动连接学校账号。' }); return; }
            if (!cache || cache.account !== owner || !Object.keys(cache.meters).length) { this.setData({ error: '请先选择照明或空调电表' }); return; }
            await energyCollector.collect(true);
            if (this._visible && attempt === this._request) this.render();
        } catch (error) {
            if (this._visible && attempt === this._request) this.setData({ error: error instanceof Error ? error.message : '电量刷新失败，已保留原有记录' });
        } finally {
            if (this._visible && attempt === this._request) this.setData({ refreshing: false });
        }
    },
    async choose(event: WechatMiniprogram.TouchEvent) {
        if (this.data.busy || this.data.refreshing || this.data.collecting) return;
        if (!identity()) { this.login(); return; }
        this._kind = event.currentTarget.dataset.kind === 'ac' ? 'ac' : 'lighting';
        this._scope = {}; this._trail = []; this._level = null;
        this.setData({ picking: true, pickerLabel: this._kind === 'ac' ? '选择空调电表' : '选择照明电表', pickerError: '', trail: '' });
        await this.loadLevel('area');
    },
    async loadLevel(type: string) {
        const attempt = ++this._request;
        this.setData({ busy: true, pickerError: '', nodes: [], index: 0 });
        try { const level = await locations(type, this._scope); if (attempt !== this._request) return; this._level = level; this.setData({ nodes: level.locationList }); }
        catch (error) { if (attempt === this._request) this.setData({ pickerError: error instanceof Error ? error.message : '读取电表列表失败' }); }
        finally { if (attempt === this._request) this.setData({ busy: false }); }
    },
    pick(event: WechatMiniprogram.PickerChange) { this.setData({ index: Number(event.detail.value) }); },
    async next() {
        if (this.data.busy || !this._level) return;
        const node = this.data.nodes[this.data.index]; if (!node) return;
        this._trail.push(node.name || node.id);
        this.setData({ trail: this._trail.join(' / ') });
        if (this._level.end) {
            const attempt = ++this._request;
            this.setData({ busy: true, pickerError: '' });
            try { await queryMeter(this._kind, { room: node.id, name: this._trail.join(' / ') }); if (attempt === this._request) { this.setData({ picking: false }); this.render();energyCollector.replan(); } }
            catch (error) { if (attempt === this._request) { this._trail.pop(); this.setData({ trail: this._trail.join(' / '), pickerError: error instanceof Error ? error.message : '电量查询失败' }); } }
            finally { if (attempt === this._request) this.setData({ busy: false }); }
        } else {
            this._scope[canonicalLevel(this._level.locationType)] = node.id;
            if (!this._level.nextLocationType || this._trail.length > 8) { this.setData({ pickerError: '学校房间层级不完整，请重新选择' }); return; }
            await this.loadLevel(this._level.nextLocationType);
        }
    },
    cancel() { this._request++; this.setData({ picking: false, busy: false }); },
});
