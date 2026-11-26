import { shareEntry, enablePageSharing } from '../../services/page-share';
import { ready, identity } from '../../services/auth';
import { MeterKind, Meter, readEnergy, queryMeter, officialElectricityEntry } from '../../services/electricity';
import { cardBalance } from '../../services/campus';
import { electricityPaymentOptions, electricityPaymentRecord, payElectricityBalance, acknowledgeUnpaidElectricity, isElectricityAmount } from '../../services/electricity-payment';
import { energyCollector } from '../../services/energy-collector';
import { syncLabel } from '../../services/schedule-cache';
Page({
    ...shareEntry(),
    data: { label: '', meterName: '', amount: '', password: '', balance: '', amounts: [] as string[], needPassword: true, inputDisabled: false, canPay: false, busy: false, error: '', message: '', locked: false, receipt: '', receiptState: '' },
    _kind: 'lighting' as MeterKind, _meter: null as Meter | null, _owner: '', _epoch: 0, _visible: false, _release: null as (() => void) | null,
    onLoad(options: Record<string, string>) { this._kind = options.kind === 'ac' ? 'ac' : 'lighting';this.setData({ label: this._kind === 'ac' ? '空调电费' : '照明电费' }); },
    async onShow() {
        enablePageSharing(false);this._visible = true;const epoch = ++this._epoch;
        if (!this._release) this._release = energyCollector.hold();
        await ready();if (!this._visible || epoch !== this._epoch) return;
        const owner = identity(), cache = readEnergy();this._owner = owner;this._meter = cache?.account === owner ? cache.meters[this._kind] || null : null;
        this.setData({ meterName: this._meter?.name || '', password: '', busy: false });this.receipt();
        if (!owner || !this._meter) { this.setData({ error: '请先登录并在电量页选择对应电表', canPay: false });return; }
        await this.load();
    },
    onHide() { this._visible = false;this._epoch++;this.setData({ password: '', busy: false });if (this._release) this._release();this._release = null; },
    onUnload() { this.onHide(); },
    valid(epoch: number) { return this._visible && epoch === this._epoch && identity() === this._owner; },
    receipt() {
        const record = electricityPaymentRecord();
        this.setData({ locked: record?.state === 'unresolved', receipt: record ? (record.kind === 'ac' ? '空调' : '照明') + ' · ¥' + record.amount.toFixed(2) + ' · ' + syncLabel(record.at) : '', receiptState: !record ? '' : ({ unresolved: '结果待核对，可能已扣款，请勿重复支付', accepted: '学校已受理，到账以学校流水和实际电量为准', rejected: '学校明确拒绝了本次缴费', reviewed: '本人已核对并解除了本机重复支付保护' })[record.state] });
    },
    async load() {
        if (this.data.busy) return;const epoch = this._epoch;this.setData({ busy: true, error: '', canPay: false });
        try {
            const [options, balance] = await Promise.all([electricityPaymentOptions(this._kind), cardBalance().catch(() => null)]);
            if (!this.valid(epoch)) return;
            this.setData({ amounts: options.amounts, needPassword: options.needPassword, inputDisabled: options.amountInputDisabled, balance: balance === null ? '' : balance.toFixed(2), canPay: options.ways.some(way => way.code === '06') && !options.hasCustomFields });
            if (options.hasCustomFields) this.setData({ error: '学校要求额外缴费信息，请使用官方页面办理' });
        } catch (error) { if (this.valid(epoch)) this.setData({ error: error instanceof Error ? error.message : '学校缴费配置读取失败' }); }
        finally { if (this._visible && epoch === this._epoch) this.setData({ busy: false }); }
    },
    amount(event: WechatMiniprogram.Input) { if (!this.data.busy && !this.data.locked) this.setData({ amount: event.detail.value }); },
    password(event: WechatMiniprogram.Input) { if (!this.data.busy) this.setData({ password: event.detail.value }); },
    chooseAmount(event: WechatMiniprogram.TouchEvent) { if (!this.data.busy && !this.data.locked) this.setData({ amount: String(event.currentTarget.dataset.amount) }); },
    rechargeCard() { wx.navigateTo({ url: '/pages/card-recharge/card-recharge' }); },
    async pay() {
        if (this.data.busy || this.data.locked || !this.data.canPay || !this._meter) return;
        const text = this.data.amount.trim(), amount = /^\d+(?:\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
        if (!isElectricityAmount(amount)) { this.setData({ error: '请输入 0.01 至 1000 元，最多两位小数' });return; }
        if (this.data.needPassword && !this.data.password) { this.setData({ error: '请输入一卡通支付密码，不是统一认证密码' });return; }
        const epoch = this._epoch, meter = { ...this._meter };let password = this.data.password;
        this.setData({ busy: true, password: '', error: '', message: '' });
        if (typeof wx.hideKeyboard === 'function') wx.hideKeyboard();
        try {
            const confirmed = await new Promise<boolean>(resolve => wx.showModal({ title: '确认缴纳' + this.data.label, content: '学校账号尾号 ' + this._owner.slice(-4) + '\n电表：' + meter.name + '\n从本人校园卡余额扣除 ¥' + amount.toFixed(2) + '。请确认房间和照明／空调分类无误。', confirmText: '确认支付', success: result => resolve(result.confirm), fail: () => resolve(false) }));
            if (!confirmed || !this.valid(epoch)) return;
            const message = await payElectricityBalance(this._kind, meter, amount, password);password = '';
            if (!this.valid(epoch)) return;
            this.setData({ message });
            const [reading, balance] = await Promise.allSettled([queryMeter(this._kind), cardBalance()]);
            if (this.valid(epoch)) {
                if (balance.status === 'fulfilled') this.setData({ balance: balance.value.toFixed(2) });
                if (reading.status === 'rejected') this.setData({ message: message + ' 最近电量暂未刷新，可返回电量页重试查询，不要重复付款。' });
            }
        } catch (error) { if (this.valid(epoch)) this.setData({ error: error instanceof Error ? error.message : '缴费结果未确认，请先核对学校流水' }); }
        finally { password = '';if (this._visible && epoch === this._epoch) { this.setData({ busy: false, password: '' });this.receipt(); } }
    },
    async reviewed() {
        if (this.data.busy) return;const record = electricityPaymentRecord(), epoch = this._epoch;if (!record || record.state !== 'unresolved') return;
        const confirmed = await new Promise<boolean>(resolve => wx.showModal({ title: '先核对学校交易流水', content: '只有你已核对这笔 ¥' + record.amount.toFixed(2) + ' 的学校流水，确认未扣款且不会再到账，才可解除本机保护。此操作不会撤销学校交易。', confirmText: '已确认未扣款', success: result => resolve(result.confirm), fail: () => resolve(false) }));
        if (!confirmed || !this.valid(epoch)) return;
        try { acknowledgeUnpaidElectricity(record);this.receipt(); } catch (error) { this.setData({ error: error instanceof Error ? error.message : '记录已变化，请重新查看' }); }
    },
    async official() {
        if (this.data.busy) return;const epoch = this._epoch;this.setData({ busy: true, error: '' });
        try {
            const entry = await officialElectricityEntry();if (!this.valid(epoch)) return;
            await new Promise<void>((resolve, reject) => wx.setClipboardData({ data: entry, success: () => resolve(), fail: reject }));
            if (this.valid(epoch)) this.setData({ message: '学校电费入口已复制。请在手机浏览器地址栏粘贴，核对电表与交易流水。链接含本人会话，勿转发。' });
        } catch (_) { if (this.valid(epoch)) this.setData({ error: '无法获取网页入口，请到豫见郑大的一卡通页面核对电费交易记录' }); }
        finally { if (this._visible && epoch === this._epoch) this.setData({ busy: false }); }
    },
});
