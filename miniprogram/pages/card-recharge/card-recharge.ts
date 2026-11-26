import { shareEntry, enablePageSharing } from '../../services/page-share';
import { identity, ready } from '../../services/auth';
import { queryRechargeCapabilities } from '../../services/card-recharge';
import { parseBalance } from '../../services/card-balance';
import { syncLabel } from '../../services/schedule-cache';
import { isRechargeAmount, createSchoolOrder, localSchoolOrder, pendingSchoolOrder, restoreSchoolOrder, hasUnresolvedSchoolOrder, queryAndReconcileSchoolOrder, archiveUnpaidSchoolOrder } from '../../services/card-order';

Page({
    ...shareEntry(),
    data: { logged: false, busy: false, balance: '', amount: '', choices: [] as string[], canOrder: false, locked: false, hasCheckout: false, reference: '', orderAmount: '', orderTime: '', status: '', message: '', error: '' },
    _epoch: 0, _owner: '', _visible: false, _checkout: '', _returned: false,
    async onShow() {
        enablePageSharing(false);
        this._visible = true;
        const epoch = ++this._epoch;
        await ready();
        if (!this._visible || epoch !== this._epoch) return;
        const owner = identity();
        if (owner !== this._owner) { this._checkout = ''; this._returned = false; this.setData({ amount: '', balance: '', choices: [], canOrder: false, message: '', error: '' }); }
        this._owner = owner;
        this.setData({ logged: !!owner });
        this.renderOrder();
        if (!owner) { this.setData({ error: '请先登录本人学校账号' }); return; }
        const saved = localSchoolOrder();
        const resume = this._returned && this._checkout === owner + ':' + saved?.reference;
        this._returned = false; this._checkout = '';
        if (hasUnresolvedSchoolOrder()) {
            try { await restoreSchoolOrder(); } catch (_) { /* Keep the order marker when its checkout link is unavailable. */ }
            if (!this.current(epoch, owner)) return;
            this.renderOrder();
        }
        await this.load();
        if (resume && this.current(epoch, owner)) await this.queryOrder();
    },
    onHide() { this._visible = false; this._epoch++; this._returned = !!this._checkout; this.setData({ busy: false }); },
    onUnload() { this._visible = false; this._epoch++; this._checkout = ''; },
    current(epoch: number, owner: string) { return this._visible && epoch === this._epoch && identity() === owner; },
    finish(epoch: number, owner: string) {
        if (!this._visible || epoch !== this._epoch) return;
        if (identity() !== owner) this.setData({ logged: !!identity(), balance: '', choices: [], canOrder: false, message: '', error: '学校登录状态已变化，请重新连接本人账号后核对订单' });
        this.setData({ busy: false }); this.renderOrder();
    },
    login() { wx.navigateTo({ url: '/pages/login/login' }); },
    networkHelp() { wx.navigateTo({ url: '/pages/diagnostics/diagnostics' }); },
    renderOrder() {
        const saved = localSchoolOrder();
        this.setData({ locked: hasUnresolvedSchoolOrder(), hasCheckout: !!pendingSchoolOrder(), reference: saved?.reference || '', orderAmount: saved ? saved.amountYuan.toFixed(2) : '', orderTime: saved ? syncLabel(saved.at) : '', status: !saved ? '' : saved.state === 'resolved' ? '学校已确认充值' : saved.state === 'archived_unpaid' ? '已归档本机记录（不代表学校已取消）' : '结果待核对，请勿重复下单' });
    },
    inputAmount(event: WechatMiniprogram.Input) { if (!this.data.busy && !this.data.locked) this.setData({ amount: event.detail.value, error: '' }); },
    chooseAmount(event: WechatMiniprogram.TouchEvent) { if (!this.data.busy && !this.data.locked) this.setData({ amount: String(event.currentTarget.dataset.amount), error: '' }); },
    async load() {
        if (this.data.busy) return;
        const owner = identity(), epoch = this._epoch;
        if (!owner) { this.login(); return; }
        this.setData({ busy: true, error: '', canOrder: false });
        try {
            const config = await queryRechargeCapabilities();
            if (!this.current(epoch, owner)) return;
            this.setData({ balance: parseBalance({ balance: config.balance }).toFixed(2), choices: config.amounts.filter(value => isRechargeAmount(Number(value))), canOrder: config.wapEnabled && !!config.webPayCode });
        } catch (error) { if (this.current(epoch, owner)) this.setData({ error: error instanceof Error ? error.message : '学校充值配置读取失败' }); }
        finally { this.finish(epoch, owner); }
    },
    async create() {
        if (this.data.busy || this.data.locked || !this.data.canOrder) return;
        const owner = identity(), epoch = this._epoch, text = this.data.amount.trim();
        if (!owner || owner !== this._owner) return;
        const amount = /^\d+(?:\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
        if (!isRechargeAmount(amount)) { this.setData({ error: '请输入 5 至 1000 元，最多两位小数' }); return; }
        this.setData({ busy: true, error: '', message: '' });
        try {
            const confirmed = await new Promise<boolean>(resolve => wx.showModal({ title: '确认校园卡充值', content: '本人学校账号尾号 ' + owner.slice(-4) + '，充值 ¥' + amount.toFixed(2) + '。将创建学校订单；随后需你在学校收银台核对收款方并确认付款。', confirmText: '确认下单', success: result => resolve(result.confirm), fail: () => resolve(false) }));
            if (!confirmed || !this.current(epoch, owner)) return;
            await createSchoolOrder(amount);
            if (this.current(epoch, owner)) this.setData({ message: '已取得学校订单。请继续前往学校收银台付款；此时尚未确认扣款或到账。' });
        } catch (error) { if (this.current(epoch, owner)) this.setData({ error: error instanceof Error ? error.message : '订单结果未确认，请先查单，勿重复提交' }); }
        finally { this.finish(epoch, owner); }
    },
    async copyCheckout() {
        if (this.data.busy) return;
        const owner = identity(), epoch = this._epoch;
        if (!owner) return;
        this.setData({ busy: true, error: '' });
        try {
            const order = pendingSchoolOrder() || await restoreSchoolOrder();
            if (!this.current(epoch, owner)) return;
            if (!order) throw new Error('付款链接无法恢复。请先核对已有订单，不要重复创建');
            await new Promise<void>((resolve, reject) => wx.setClipboardData({ data: order.checkoutUrl, success: () => resolve(), fail: () => reject(new Error('复制失败，请重试')) }));
            if (!this.current(epoch, owner)) return;
            this._checkout = owner + ':' + order.reference;
            this.setData({ message: '本单链接已复制。打开 Safari 或手机自带浏览器，粘贴到地址栏，核对 ¥' + order.amountYuan.toFixed(2) + ' 和收款方后付款。链接仅供本人使用，勿转发。返回后会查询这笔订单，返回操作不代表支付成功。' });
            wx.showModal({ title: '在学校收银台付款', content: '请切换到手机浏览器，在地址栏粘贴刚复制的链接，再核对金额和收款方。付款后返回本页查单。', showCancel: false, confirmText: '知道了' });
        } catch (error) { if (this.current(epoch, owner)) this.setData({ error: error instanceof Error ? error.message : '无法复制付款链接' }); }
        finally { this.finish(epoch, owner); }
    },
    async queryOrder() {
        if (this.data.busy) return;
        const owner = identity(), epoch = this._epoch, saved = localSchoolOrder();
        if (!owner || !saved?.reference) { this.setData({ error: '本机没有可查询的订单号，请在学校充值记录核对' }); return; }
        this.setData({ busy: true, error: '' });
        try {
            const result = await queryAndReconcileSchoolOrder(saved.reference);
            if (this.current(epoch, owner)) this.setData({ message: result.description });
        } catch (error) { if (this.current(epoch, owner)) this.setData({ error: error instanceof Error ? error.message : '学校订单状态查询失败' }); }
        finally { this.finish(epoch, owner); }
    },
    async archiveUnpaid() {
        if (this.data.busy) return;
        const owner = identity(), epoch = this._epoch, saved = localSchoolOrder();
        if (!owner || !saved || !hasUnresolvedSchoolOrder()) return;
        this.setData({ busy: true, error: '' });
        try {
            const confirmed = await new Promise<boolean>(resolve => wx.showModal({ title: '归档未付款记录', content: '仅在你确认这笔 ¥' + saved.amountYuan.toFixed(2) + ' 未付款、未扣款，且不会再支付旧链接时继续。此操作不取消学校订单。若可能已扣款，请取消并先查单。', confirmText: '确认未付款', success: result => resolve(result.confirm), fail: () => resolve(false) }));
            if (!confirmed || !this.current(epoch, owner)) return;
            archiveUnpaidSchoolOrder(saved, true);
            this.setData({ message: '已归档本机未付款记录。不要再支付旧链接。' });
        } catch (error) { if (this.current(epoch, owner)) this.setData({ error: error instanceof Error ? error.message : '记录未能归档' }); }
        finally { this.finish(epoch, owner); }
    },
});
