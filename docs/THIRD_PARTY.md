# 第三方来源与许可

本文件记录当前代码中已识别的参考来源，第三方许可文件随源码保留。

## ZZUPocket

- 项目：https://github.com/3beuml/ZZUPocket
- 本地来源记录的参考提交：`746be4253620f352489da65f588a2a7dca6549cc`。
- MIT，版权信息：2026 3beuml。
- 学校统一认证与教务协议移植参考该项目；宿舍电量参考其 `data/ecard/EcardClient.kt` 的票据交换、在线房间树和剩余电量查询。
- 许可文件：`miniprogram/vendor/ZZUPocket-LICENSE.txt`。

## JSEncrypt

- 项目：https://github.com/travist/jsencrypt
- MIT；完整版权和许可文本保留在本地 `miniprogram/vendor/JSEncrypt-LICENSE.txt`。
- 为小程序添加局部 window/self 兼容层，通过 `wx.getRandomValues` 获取随机输入，禁用 `Math.random` 降级；用于学校公钥加密，不生成用户密钥。

## ZZUPy 许可文件

仓库还包含 `miniprogram/vendor/ZZUPy-LICENSE.txt`，标注 MIT、Copyright © 2025 Illustar0。保留该文件；其具体引用范围和对应上游地址仍待进一步核对，当前不推断其对应代码或版本。

## 微信小程序类型声明

`typings/types/wx/` 包含 Tencent 的微信 API 类型声明，文件头保留 Copyright (c) 2021 Tencent, Inc. 及完整 MIT 许可文本。请保留这些文件头。

## 项目自身许可

ZZULite 原作者有权许可的原创贡献现采用根目录 LICENSE 所列 ZZULite Attribution License 1.0（自定义、非标准 MIT）。第三方代码仍按各自许可使用，不受本项目新增署名条件的重新许可；不得删除或替换其版权声明。历史 MIT 版本说明见 ../ATTRIBUTION.md。

## 本轮电费与图表依赖

- sm-crypto 0.5.9：https://github.com/JuneAndGreen/sm-crypto ，从 npm 校验 SHA512 后引入 SM2/SM4 源码。MIT，原许可保留于 `miniprogram/vendor/sm-crypto/LICENSE-sm-crypto.txt`。将 RNG 接口改为每次由 `wx.getRandomValues` 提供的新鲜、有限长度字节，耗尽则失败，无 Math.random 或时间种子降级；导入路径改为相对 `.js`。
- jsbn 1.1.0：Tom Wu，大整数依赖。许可保留于 `miniprogram/vendor/sm-crypto/LICENSE-jsbn.txt`，保留原始声明；移除未使用的旧随机生成器，只保留 BigInteger 运算，SM2 随机数走上面的微信安全随机接口。
- 电费余额支付 v2 协议核对自学校公开前端 `https://ecard.v.zzu.edu.cn/` 的电费页面及请求封装；未复制其整份前端代码，未复用商户私钥或官方小程序 AppID。历史图的数据处理参考本地 iOS 功能的区间切换、缺口和极值规则，公开小程序没有引入任何私人宿舍历史、树莓派地址或 Tailscale 代码。
