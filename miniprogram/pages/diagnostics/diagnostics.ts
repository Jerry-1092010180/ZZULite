import { ready } from '../../services/auth';
import { queryRechargeCapabilities } from '../../services/card-recharge';
import { connectionFailure, transportCode } from '../../services/network';
const services = [
    { name: '认证公钥接口', url: 'https://cas.s.zzu.edu.cn/token/jwt/publicKey' },
    { name: '教务校区列表（与教室页相同入口）', url: 'https://jwxt.zzu.edu.cn/eams-micro-server/api/v1/room/place/campus' },
    { name: '一卡通', url: 'https://ecard.v.zzu.edu.cn/' },
    { name: '学校收银台', url: 'https://payment.v.zzu.edu.cn/' },
];
Page({
    data: {
        running: false, network: '', showRecharge: false,
        checkingRecharge: false, rechargeResult: '',
        services: services.map(item => ({ ...item, result: '尚未检测' })),
    },
    onShow() {
        let showRecharge = false;
        try { showRecharge = wx.getAccountInfoSync().miniProgram.envVersion === 'develop'; } catch (_) {}
        this.setData({ showRecharge });
    },
    async checkRecharge() {
        if (!this.data.showRecharge) return;
        if (this.data.checkingRecharge) return;
        this.setData({ checkingRecharge: true, rechargeResult: '' });
        try {
            await ready();
            const result = await queryRechargeCapabilities();
            this.setData({ rechargeResult: '学校充值配置已返回。\n预设金额：' + (result.amounts.join('、') || '未提供') + '\n渠道：' + (result.channels.map(item => item.name + '（' + item.code + ' / ' + item.tradeType + '）').join('、') || '未提供可选渠道') + '\n网页收银台：' + (result.wapEnabled ? '学校已启用' : '未启用') + '\n仅代表配置可读，尚未验证当前 AppID 的支付授权，未创建订单或付款。' });
        } catch (error) { this.setData({ rechargeResult: error instanceof Error ? error.message : '充值渠道检测失败' }); }
        finally { this.setData({ checkingRecharge: false }); }
    },
    async checkNetwork() {
        if (this.data.running)
            return;
        this.setData({ running: true });
        if (typeof wx.getNetworkType === 'function') wx.getNetworkType({ success: result => this.setData({ network: result.networkType === 'none' ? '当前无网络' : '当前网络：' + result.networkType }) });
        for (let index = 0; index < services.length; index++) {
            this.setData({ [`services[${index}].result`]: '检测中…' });
            const started = Date.now();
            await new Promise<void>(resolve => {
                wx.request({
                    url: services[index].url,
                    method: 'GET', timeout: 10000,
                    success: response => {
                        const status = response.statusCode;
                        this.setData({ [`services[${index}].result`]: `收到 HTTP ${status}；` + (status >= 300 && status < 400 ? '存在跳转，请比较校园网与蜂窝网络结果' : status === 401 ? '服务可达，本次未携带学校凭据' : '服务有响应，未验证登录及业务查询') });
                    },
                    fail: error => {
                        const code = transportCode(error);
                        this.setData({ [`services[${index}].result`]: connectionFailure(services[index].url, error.errMsg || '') + (code ? '（' + code + '）' : '') + ' · ' + Math.max(0, Math.round((Date.now() - started) / 1000)) + '秒' });
                    },
                    complete: () => resolve(),
                });
            });
        }
        this.setData({ running: false });
    },
});
