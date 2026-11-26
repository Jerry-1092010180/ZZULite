import { identity, sessionRevision } from './auth';
import { ecardRead, ecardToken, MeterKind, Meter, readEnergy, roomBody } from './electricity';
import { request } from './network';
import { encryptSchoolPayment, decryptSchoolPayment } from './school-payment-crypto';

export interface ElectricityPaymentOptions {
    ways: { code: string; name: string }[];
    balanceOnly: boolean;
    amounts: string[];
    needPassword: boolean;
    amountInputDisabled: boolean;
    hasCustomFields: boolean;
}
export function parseElectricityPaymentOptions(value: unknown): ElectricityPaymentOptions {
    const data = value as { payWayList?: unknown; amtGroupList?: { amt?: unknown }[]; needPwd?: unknown; amtInputDisabled?: unknown; customFieldList?: unknown[] } | null;
    if (!data || !Array.isArray(data.payWayList)) throw new Error('学校未返回电费支付方式，请在官方页面确认');
    const ways = data.payWayList.filter((way): way is { code: string; name: string } => !!way && typeof way === 'object' && typeof way.code === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(way.code) && typeof way.name === 'string' && !!way.name.trim()).map(way => ({ code: way.code, name: way.name.slice(0, 40) }));
    if (!ways.length) throw new Error('学校当前没有提供可用的电费支付方式，请稍后再试');
    const amounts = (Array.isArray(data.amtGroupList) ? data.amtGroupList : []).filter(item => item && isElectricityAmount(Number(item.amt))).map(item => String(item.amt));
    return { ways, balanceOnly: ways.every(way => way.code === '06'), amounts, needPassword: data.needPwd !== false, amountInputDisabled: data.amtInputDisabled === true, hasCustomFields: Array.isArray(data.customFieldList) && data.customFieldList.length > 0 };
}
// Read the selected meter's school configuration; never infer electricity
// channels from the separate campus-card recharge configuration.
export async function electricityPaymentOptions(kind: MeterKind): Promise<ElectricityPaymentOptions> {
    const owner = identity(), stored = readEnergy();
    const meter = stored?.account === owner ? stored.meters[kind] : undefined;
    if (!owner || !meter) throw new Error('请先登录并选择要缴费的电表');
    const result = await ecardRead<{ success: boolean; resultData?: unknown }>('/server/utilities/config', { ...roomBody(meter.room), appId: 'electric' });
    const current = readEnergy();
    if (identity() !== owner || current?.account !== owner || current.meters[kind]?.room !== meter.room) throw new Error('账号或电表已变化，请重新选择缴费入口');
    if (result?.success !== true) throw new Error('学校未确认电费配置，请稍后重试');
    return parseElectricityPaymentOptions(result.resultData);
}

export interface ElectricityPaymentRecord { account: string; kind: MeterKind; room: string; meterName: string; amount: number; at: number; state: 'unresolved' | 'accepted' | 'rejected' | 'reviewed' }
const RECORD_PREFIX = 'zzu.energy.payment.v1.';
const BASE = 'https://ecard.v.zzu.edu.cn';
let submitting = false;
export function isElectricityAmount(amount: number): boolean { return Number.isFinite(amount) && amount >= 0.01 && amount <= 1000 && Math.abs(amount * 100 - Math.round(amount * 100)) < 0.000001; }
export function electricityPaymentRecord(owner = identity()): ElectricityPaymentRecord | null {
    if (!owner) return null;
    const value = wx.getStorageSync(RECORD_PREFIX + encodeURIComponent(owner)) as ElectricityPaymentRecord;
    return value && value.account === owner && (value.kind === 'lighting' || value.kind === 'ac') && typeof value.room === 'string' && isElectricityAmount(value.amount) && Number.isFinite(value.at) && ['unresolved', 'accepted', 'rejected', 'reviewed'].includes(value.state) ? value : null;
}
function storeRecord(record: ElectricityPaymentRecord): void { wx.setStorageSync(RECORD_PREFIX + encodeURIComponent(record.account), record); }
export function acknowledgeUnpaidElectricity(record: ElectricityPaymentRecord): void {
    const current = electricityPaymentRecord();
    if (!current || current.state !== 'unresolved' || current.at !== record.at || current.room !== record.room || current.amount !== record.amount) throw new Error('待核对记录已变化，请重新查看');
    storeRecord({ ...current, state: 'reviewed' });
}
function sameMeter(owner: string, kind: MeterKind, meter: Meter, revision: number): void {
    const cache = readEnergy();
    if (identity() !== owner || sessionRevision() !== revision || cache?.account !== owner || cache.meters[kind]?.room !== meter.room) throw new Error('学校账号或电表已变化，未提交缴费，请重新核对');
}
// Financial operation: invoked only after the user's explicit amount/meter
// confirmation. Never use ecardRead's automatic retry for authorization or pay.
export async function payElectricityBalance(kind: MeterKind, meter: Meter, amount: number, password: string): Promise<string> {
    const owner = identity();
    const revision = sessionRevision();
    if (!owner) throw new Error('请先登录本人学校账号');
    if (submitting || electricityPaymentRecord(owner)?.state === 'unresolved') throw new Error('已有缴费结果待核对，请勿重复提交');
    if (!isElectricityAmount(amount)) throw new Error('请输入 0.01 至 1000 元，最多两位小数');
    sameMeter(owner, kind, meter, revision);
    submitting = true;
    let responseKey = '';
    try {
        const options = await electricityPaymentOptions(kind);
        if (!options.ways.some(way => way.code === '06')) throw new Error('学校当前未开放校园卡余额缴电费');
        if (options.hasCustomFields) throw new Error('学校要求补充缴费信息，请改用官方页面办理');
        if (options.amountInputDisabled && !options.amounts.some(value => Number(value) === amount)) throw new Error('学校仅允许选择预设缴费金额');
        if (options.needPassword && !password) throw new Error('请输入一卡通支付密码，不是统一认证密码');
        const credential = await ecardToken();
        sameMeter(owner, kind, meter, revision);
        const crypto = await request<{ success: boolean; resultData?: { id?: unknown; publicKey?: unknown; protocolVersion?: unknown } }>(BASE + '/server/auth/getEncrypt', 'POST', { protocolVersion: 2 }, { Authorization: credential });
        const material = crypto?.resultData;
        if (crypto?.success !== true || !material || !['string', 'number'].includes(typeof material.id) || !/^[A-Za-z0-9_-]{1,160}$/.test(String(material.id)) || typeof material.publicKey !== 'string' || Number(material.protocolVersion) !== 2) throw new Error('学校未提供兼容的支付加密信息，未提交缴费');
        const encrypted = await encryptSchoolPayment({ ...roomBody(meter.room), appId: 'electric', payCode: '06', amt: amount.toFixed(2), ...(options.needPassword ? { password } : {}), timestamp: Date.now(), customfield: {} }, material.publicKey);
        password = ''; responseKey = encrypted.responseKey;
        sameMeter(owner, kind, meter, revision);
        const datetime = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
        const transaction = await request<{ success: boolean; resultData?: unknown }>(BASE + '/server/consume/transaction', 'POST', { datetime }, { Authorization: credential });
        if (transaction?.success !== true || typeof transaction.resultData !== 'string' || !transaction.resultData) throw new Error('学校未返回交易授权，未提交缴费');
        sameMeter(owner, kind, meter, revision);
        const record: ElectricityPaymentRecord = { account: owner, kind, room: meter.room, meterName: meter.name, amount, at: Date.now(), state: 'unresolved' };
        // Durable lock precedes the one financial HTTP call. Failure to save it
        // aborts submission; a timeout or logout never silently unlocks it.
        storeRecord(record);
        try {
            const raw = await request<unknown>(BASE + '/server/utilities/pay', 'POST', { id: material.id, params: encrypted.params, sm4Key: encrypted.sm4Key }, { Authorization: credential, transactionId: transaction.resultData });
            const result = decryptSchoolPayment(raw, responseKey);
            if (result?.success === true) {
                storeRecord({ ...record, state: 'accepted' });
                return '学校已受理这笔电费缴纳。请刷新电量，并以学校交易流水和实际到账为准。';
            }
            const message = typeof result?.message === 'string' ? result.message : '';
            if (/支付密码.*(?:错误|不正确)|(?:余额不足)|(?:金额.*(?:超限|不合法|无效))/.test(message)) {
                storeRecord({ ...record, state: 'rejected' });
                throw new Error(/密码/.test(message) ? '学校拒绝缴费：支付密码不正确，请核对后再试' : /余额/.test(message) ? '学校拒绝缴费：校园卡余额不足，请先充值校园卡' : '学校拒绝缴费：金额不符合学校要求');
            }
            throw new Error('尚未取得可确认的学校缴费结果，请先核对官方流水，勿重复支付');
        } catch (error) {
            const latest = electricityPaymentRecord(owner);
            if (latest?.state === 'unresolved') throw new Error('缴费结果待核对，可能已扣款。请查看学校交易流水，确认前不要重复提交');
            throw error;
        }
    } finally { password = ''; responseKey = ''; submitting = false; }
}
