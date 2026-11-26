import { isSchoolApiUrl } from './school-origin';
let unauthorizedHandler: ((failedToken: string) => void) | null = null;
export class SchoolHttpError extends Error {
    constructor(message: string, readonly status: number) { super(message); this.name = 'SchoolHttpError'; }
}
export class SchoolTransportError extends Error {
    constructor(message: string) { super(message); this.name = 'SchoolTransportError'; }
}
export function onUnauthorized(handler: (failedToken: string) => void): void { unauthorizedHandler = handler; }
// Retain transport codes, never raw messages: those may contain signed URLs.
export function transportCode(error: { errMsg?: string; errno?: number; errCode?: number }): string {
    const raw = error.errMsg || '';
    const codes = raw.match(/\bERR_[A-Z_]{3,60}\b/g) || [];
    const native = raw.match(/(?:request:fail\s+|NSURLErrorDomain[^\r\n]{0,40}?Code=)(-\d{1,6})\b/);
    if (native) codes.push(native[1]);
    for (const key of ['errno', 'errCode'] as const) {
        const value = error[key];
        if (typeof value === 'number' && Number.isSafeInteger(value)) codes.push(key + '=' + value);
    }
    return Array.from(new Set(codes)).slice(0, 4).join(' / ');
}
function serviceName(url: string): string {
    return url.startsWith('https://jwxt.zzu.edu.cn/') ? '教务系统' : url.startsWith('https://cas.s.zzu.edu.cn/') ? '学校认证' : url.startsWith('https://ecard.v.zzu.edu.cn/') ? '一卡通' : '学校服务';
}
// Report the failure category without exposing credential-bearing URLs or the
// school's HTML response. Transport errors must never discard a valid session.
export function connectionFailure(url: string, message: string): string {
    const name = serviceName(url), detail = message.toLowerCase();
    if (/domain.*list|not.*url.*list|url.*not.*list/.test(detail)) return name + '域名未加入小程序合法域名，请联系开发者处理';
    if (/ssl|tls|cert/.test(detail)) return name + '的安全连接或证书校验失败。请检查手机时间及代理/VPN；也可切换网络重试，勿安装陌生证书';
    if (/name.*(resolv|resolut)|dns|host.*(not found|resolv)|err_name/.test(detail)) return name + '域名解析失败，请切换网络或检查 DNS/代理设置。本机缓存及登录状态已保留';
    if (/timeout|timed out|deadline/.test(detail)) return name + '连接超时，尚无法判断是网络还是学校服务响应较慢。请切换网络重试；本机缓存及登录状态已保留';
    if (/disconnect|offline|network.*unavailable|internet.*disconnect/.test(detail)) return '当前网络不可用，已保留本机缓存，联网后可重新同步';
    return '无法连接' + name + '，请切换网络重试，或检查代理/VPN。本机缓存及登录状态已保留';
}
export function request<T>(url: string, method: 'GET' | 'POST' = 'GET', data?: object | string, header: Record<string, string> = {}, options: { timeoutMs?: number } = {}): Promise<T> {
    if (!isSchoolApiUrl(url)) return Promise.reject(new Error('已阻止未验证的服务地址，未发送请求或登录凭据'));
    const started = Date.now();
    const timeout = typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) ? Math.min(45000, Math.max(1000, options.timeoutMs)) : 15000;
    return new Promise((resolve, reject) => wx.request<T>({
        url, method, data, header, timeout,
        success: response => {
            if (response.statusCode >= 300 && response.statusCode < 400)
                return reject(new Error(serviceName(url) + '跳转到了认证入口。请先切换网络重试；如果校园网可用而校外不可用，则需学校恢复校外访问或使用合规校园连接。本机缓存和登录状态已保留'));
            if (response.statusCode === 401) {
                const authKey = Object.keys(header).find(key => /^(authorization|x-id-token)$/i.test(key));
                if (unauthorizedHandler && authKey)
                    unauthorizedHandler(header[authKey]);
                return reject(new SchoolHttpError('登录状态失效，请重新登录', 401));
            }
            if (response.statusCode === 403)
                return reject(new SchoolHttpError('该账号无此系统访问权限；研究生课表需使用独立系统', 403));
            if (response.statusCode < 200 || response.statusCode >= 300)
                return reject(new SchoolHttpError(`学校服务返回 HTTP ${response.statusCode}`, response.statusCode));
            if (typeof response.data === 'string' && /^\s*(?:<!doctype\s+html|<html[\s>]|<form[\s>])/i.test(response.data))
                return reject(new Error(serviceName(url) + '返回了网页而非接口数据，可能被转到登录或网络认证页。请切换网络重试，本机缓存和登录状态已保留'));
            resolve(response.data);
        },
        fail: error => {
            const code = transportCode(error);
            reject(new SchoolTransportError(connectionFailure(url, error.errMsg || '') + (code ? '（' + code + '）' : '') + ' · ' + Math.max(0, Math.round((Date.now() - started) / 1000)) + '秒'));
        },
    }));
}
export function randomBytes(length: number): Promise<Uint8Array> {
    if (typeof wx.getRandomValues !== 'function')
        return Promise.reject(new Error('当前微信不支持安全随机数，请升级微信后重试'));
    return new Promise((resolve, reject) => wx.getRandomValues({ length,
        success: result => resolve(new Uint8Array(result.randomValues)),
        fail: () => reject(new Error('当前微信不支持安全随机数，请升级微信后重试')),
    }));
}
export function query(values: Record<string, string>): string {
    return Object.keys(values).map(key => `${encodeURIComponent(key)}=${encodeURIComponent(values[key])}`).join('&');
}
