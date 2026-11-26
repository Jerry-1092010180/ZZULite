const assert = require('node:assert/strict');
module.exports = async function checkNetwork(harness) {
  const h=harness(), auth=h.load('services/auth.ts');
  await auth.beginLogin('20260001','测试密码123!');
  const n=h.load('services/network.ts'), url='https://jwxt.zzu.edu.cn/test?token=PRIVATE';
  assert.equal(n.transportCode({errMsg:'request:fail -102:net::ERR_CONNECTION_REFUSED https://private/?token=SECRET',errno:600001}), 'ERR_CONNECTION_REFUSED / -102 / errno=600001');
  assert.equal(n.transportCode({errMsg:'request:fail SECRET token=PRIVATE'}),'');
  for (const [raw,match] of [['url not in domain list',/合法域名/],['ERR_NAME_NOT_RESOLVED',/解析失败/],['a TLS error occurred',/证书/],['request:fail timeout',/超时/],['network is unavailable',/网络不可用/]]) {
    const message=n.connectionFailure(url,raw);assert.match(message,match);assert.ok(!message.includes('PRIVATE'));
  }
  for(const response of [{statusCode:302,data:''},{statusCode:200,data:'<!doctype html><html>PRIVATE</html>'}]) {
    h.wx.request=o=>queueMicrotask(()=>o.success(response));
    await assert.rejects(()=>n.request(url,'GET',undefined,{Authorization:auth.token()}),/缓存和登录状态已保留/);
    assert.equal(auth.identity(),'20260001');
  }
  h.wx.request=o=>queueMicrotask(()=>o.fail({errMsg:'request:fail timeout token=PRIVATE'}));
  await assert.rejects(()=>n.request(url),/超时/);assert.equal(auth.identity(),'20260001');
  let timeout;
  h.wx.request=o=>{timeout=o.timeout;queueMicrotask(()=>o.fail({errMsg:'request:fail timeout'}));};
  await assert.rejects(()=>n.request(url),n.SchoolTransportError);assert.equal(timeout,15000);
  const campus=h.load('services/campus.ts');
  await assert.rejects(()=>campus.campuses(),/校区列表查询失败.*超时/);assert.equal(timeout,30000);
  await assert.rejects(()=>campus.buildings(1),/楼栋列表查询失败.*超时/);
  await assert.rejects(()=>campus.rooms(1,'2026-11-26',1),/教室占用查询失败.*超时/);
  assert.equal(auth.identity(),'20260001');
  const energy=h.load('services/electricity.ts');let exchanges=0,reads=0;
  h.wx.request=o=>{
    const p=new URL(o.url).pathname;let response;
    if(p==='/server/auth/host/open')response={statusCode:302,header:{Location:'https://ecard.v.zzu.edu.cn/?tid=fixture'},data:''};
    else if(p==='/server/auth/getToken'){exchanges++;response={statusCode:200,data:{resultData:{accessToken:'ecard-'+exchanges}}};}
    else {assert.equal(p,'/server/utilities/config');reads++;response=o.header.Authorization==='ecard-1'?{statusCode:401}:{statusCode:200,data:{success:true}};}
    queueMicrotask(()=>o.success(response));return {};
  };
  const responses=await Promise.all([energy.ecardRead('/server/utilities/config',{}),energy.ecardRead('/server/utilities/config',{})]);
  assert.ok(responses.every(x=>x.success));assert.equal(exchanges,2);assert.equal(reads,4);assert.equal(auth.identity(),'20260001');
  await assert.rejects(()=>energy.ecardRead('/server/utilities/pay',{}),/不允许自动重试/);assert.equal(reads,4);
  h.wx.request=o=>queueMicrotask(()=>o.fail({errMsg:'timeout'}));
  await assert.rejects(()=>energy.ecardRead('/server/utilities/config',{}),/超时/);assert.equal(exchanges,2);
};
