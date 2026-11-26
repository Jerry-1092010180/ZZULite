import { randomBytes } from './network';

interface Sm2 { doEncrypt(message: string, publicKey: string, mode: number): string; verifyPublicKey(publicKey: string): boolean }
interface Sm4 { decrypt(message: string, key: string): string }
function hex(bytes: Uint8Array): string { return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(''); }
export async function encryptSchoolPayment(payload: object, publicKey: string): Promise<{ params: string; sm4Key: string; responseKey: string }> {
    const sm2 = require('../vendor/sm-crypto/sm2/index.js') as Sm2;
    const rng = require('../vendor/sm-crypto/sm2/rng.js') as { withEntropy<T>(bytes: Uint8Array, operation: () => T): T };
    if (!/^04[0-9a-f]{128}$/i.test(publicKey) || !sm2.verifyPublicKey(publicKey)) throw new Error('学校支付公钥无效，未提交缴费');
    const entropy = await randomBytes(1024);
    // Match the school's 16-character SM4 response-key protocol, with uniform
    // CSPRNG characters rather than the official web page's Math.random.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_+-=';
    let responseKey = '';
    for (const byte of entropy.subarray(128)) {
        if (byte < Math.floor(256 / alphabet.length) * alphabet.length) responseKey += alphabet[byte % alphabet.length];
        if (responseKey.length === 16) break;
    }
    if (responseKey.length !== 16) { entropy.fill(0); throw new Error('安全随机数不足，未提交缴费'); }
    return rng.withEntropy(entropy.subarray(0, 128), () => {
        try { return { params: sm2.doEncrypt(JSON.stringify(payload), publicKey, 1), sm4Key: sm2.doEncrypt(responseKey, publicKey, 1), responseKey }; }
        finally { entropy.fill(0); }
    });
}
export function decryptSchoolPayment(response: unknown, responseKey: string): { success?: unknown; message?: unknown; resultData?: unknown } {
    const envelope = response as { success?: unknown; data?: unknown } | null;
    if (!envelope || typeof envelope !== 'object') throw new Error('学校未返回可核对的缴费结果');
    if (envelope.success === true || typeof envelope.data !== 'string') return envelope;
    const bytes = new Uint8Array(wx.base64ToArrayBuffer(envelope.data));
    if (!bytes.length || bytes.length % 16 !== 0 || bytes.length > 65536) throw new Error('学校缴费响应格式异常');
    const sm4 = require('../vendor/sm-crypto/sm4/index.js') as Sm4;
    const key = new Uint8Array(Array.from(responseKey, character => character.charCodeAt(0)));
    return JSON.parse(sm4.decrypt(hex(bytes), hex(key)));
}
