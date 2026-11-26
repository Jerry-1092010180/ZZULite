const assert=require('node:assert/strict');
module.exports=async function checkSecurity(harness) {
  const h=harness(),origin=h.load('services/school-origin.ts'),net=h.load('services/network.ts');
  let calls=0;h.wx.request=()=>{calls++;throw Error('Untrusted request was sent');};
  for(const url of [
    'http://jwxt.zzu.edu.cn/api','https://jwxt.zzu.edu.cn.evil.invalid/api','https://jwxt.zzu.edu.cn@evil.invalid/api',
    'https://jwxt.zzu.edu.cn:444/api','https://59.70.226.18/api','//jwxt.zzu.edu.cn/api',
    'https://jwxt.zzu.edu.cn\\@evil.invalid/api',' https://jwxt.zzu.edu.cn/api','https://jwxt.zzu.edu.cn/api\n',
    'https://jwxt.zzu.edu.cn/api%0d%0aX-Test:secret','https://jwxt.zzu.edu.cn/api#secret',
  ]) {
    assert.equal(origin.isSchoolApiUrl(url),false);
    await assert.rejects(()=>net.request(url,'POST',{password:'DO-NOT-SEND'},{Authorization:'DO-NOT-SEND'}),/未发送请求或登录凭据/);
  }
  assert.equal(calls,0);
  for(const name of ['cas.s','jwxt','ecard.v','payment.v'])assert.equal(origin.isSchoolApiUrl('https://'+name+'.zzu.edu.cn/path?test=1'),true);
  const e=h.load('services/electricity.ts');
  assert.equal(e.tidFromLocation('https://ecard.v.zzu.edu.cn?tid=test'),'test');
  for(const url of ['/\\evil.invalid/?tid=secret','//evil.invalid/?tid=secret','https://ecard.v.zzu.edu.cn/#?tid=secret'])assert.equal(e.tidFromLocation(url),'');
  const summary=e.ticketSummary({Location:'https://USERNAME:PASSWORD@evil.invalid/?tid=SECRET','Content-Type':'text/html'},'<title>PRIVATE PERSON</title><div class="txt">PRIVATE NAME</div>');
  assert.match(summary,/非受信地址/);assert.doesNotMatch(summary,/USERNAME|PASSWORD|SECRET|PRIVATE/);
  // A late successful login must not clear course snapshots after cancellation.
  const late=harness(),a=late.load('services/auth.ts'),native=late.wx.request;let response;
  late.wx.request=o=>{if(new URL(o.url).pathname.endsWith('/passwordLogin')){response=o;return {};}return native(o);};
  const pending=a.beginLogin('20260001','测试密码123!');await new Promise(resolve=>setImmediate(resolve));assert.ok(response);
  a.cancelLogin();late.memory['zzu.schedule.launch']={account:'new-owner',sessions:[]};
  response.success({statusCode:200,data:{code:0,data:{idToken:'h.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.s'}}});
  await assert.rejects(()=>pending,/登录已取消/);assert.equal(late.memory['zzu.schedule.launch'].account,'new-owner');
  // Failed replacement must not restore the previous account on next launch.
  const failed=harness();failed.secure['zzu.session.v1']={account:'old-owner',token:'h.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.s'};
  failed.wx.setStorage=o=>queueMicrotask(()=>o.fail({}));
  const fa=failed.load('services/auth.ts');await fa.beginLogin('20260001','测试密码123!');assert.equal(fa.identity(),'20260001');assert.equal(failed.secure['zzu.session.v1'],undefined);
  // Re-authenticating the same account during either awaited authorization
  // stage must not continue an old financial request.
  for(const stage of ['config','transaction']) {
    const x=harness(),auth=x.load('services/auth.ts');await auth.beginLogin('20260001','测试密码123!');
    let release,orders=0;const config={amounts:['10'],wapEnabled:true,webPayCode:'07'};
    x.load('services/card-recharge.ts').queryRechargeCapabilities=()=>stage==='config'?new Promise(resolve=>{release=()=>resolve(config);}):Promise.resolve(config);
    x.load('services/electricity.ts').ecardToken=async()=>'ecard-fixture';
    if(stage==='transaction')x.wx.request=o=>{
      if(o.url.endsWith('/consume/transaction')){release=()=>o.success({statusCode:200,data:{success:true,resultData:'fixture'}});return {};}
      orders++;throw Error('Stale authorization must not create an order');
    };
    const service=x.load('services/card-order.ts'),flight=service.createSchoolOrder(10);await new Promise(resolve=>setImmediate(resolve));assert.ok(release);
    auth.cancelLogin();assert.equal(auth.identity(),'20260001');release();
    await assert.rejects(()=>flight,/登录状态已变化/);assert.equal(orders,0);assert.equal(x.memory['zzu.cardOrder.pending'],undefined);
  }
  const ttl=harness();await ttl.load('services/auth.ts').beginLogin('20260001','测试密码123!');let count=0;
  ttl.load('services/card-recharge.ts').queryRechargeCapabilities=async()=>({amounts:['10'],wapEnabled:true,webPayCode:'07'});
  ttl.load('services/electricity.ts').ecardToken=async()=>'ecard-fixture';
  ttl.wx.request=o=>{
    let data;
    if(o.url.endsWith('/consume/transaction'))data={success:true,resultData:'transaction'};
    else {count++;data={success:true,resultData:{partnerJourno:'123456789012345',wapPayInfo:{orderInfo:{partnerid:'fixture',merchantno:'fixture',journo:'fixture-order',channelno:'fixture',payResultUrl:'https://ecard.v.zzu.edu.cn/',goodsname:'fixture',txamt:1000,openid:'fixture'},extend:{accessToken:'fixture'}}}};}
    queueMicrotask(()=>o.success({statusCode:200,data}));return {};
  };
  const orders=ttl.load('services/card-order.ts');await orders.createSchoolOrder(10);assert.ok(orders.pendingSchoolOrder());
  ttl.memory['zzu.cardOrder.pending'].at-=31*60000;assert.equal(orders.pendingSchoolOrder(),null);assert.equal(orders.hasUnresolvedSchoolOrder(),true);
  await assert.rejects(()=>orders.createSchoolOrder(10),/核对学校订单/);assert.equal(count,1);
  const raw={partnerJourno:'123456789012345',wapPayInfo:{orderInfo:{partnerid:'fixture',merchantno:'fixture',journo:'fixture-order',channelno:'fixture',payResultUrl:'https://ecard.v.zzu.edu.cn/\r\nHost:evil.invalid',goodsname:'fixture',txamt:1000,openid:'fixture'},extend:{accessToken:'fixture'}}};
  assert.throws(()=>orders.parseSchoolOrder(raw,10),/回调地址/);
  assert.equal(orders.schoolCashierPreviewUrl({checkoutUrl:'https://payment.v.zzu.edu.cn/WapCashDesk/e-pay/payways.html?orderInfo=x\n',amountYuan:10,reference:'fixture'}),'');
};
