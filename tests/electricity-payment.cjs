const assert=require('node:assert/strict');
const crypto=require('node:crypto');
module.exports=async function checkBalancePayment(harness) {
  const privateKey='1'.padStart(64,'0');
  const check=harness(), sm2=check.load('vendor/sm-crypto/sm2/index.js'), sm4=check.load('vendor/sm-crypto/sm4/index.js');
  const publicKey=sm2.getPublicKeyFromPrivateKey(privateKey), encryption=check.load('services/school-payment-crypto.ts');
  const secret={password:'FAKE-PAYMENT-PASSWORD',amt:'10.00',room:'01-02--03-04'};
  const encrypted=await encryption.encryptSchoolPayment(secret,publicKey);
  assert.deepEqual(JSON.parse(sm2.doDecrypt(encrypted.params,privateKey,1)),secret);
  assert.equal(sm2.doDecrypt(encrypted.sm4Key,privateKey,1),encrypted.responseKey);
  assert.throws(()=>sm2.doEncrypt('no entropy',publicKey,1),/entropy/);
  await assert.rejects(()=>encryption.encryptSchoolPayment(secret,'04'+'0'.repeat(128)),/公钥无效/);
  const cipher=crypto.createCipheriv('sm4-ecb',Buffer.from(encrypted.responseKey),null);
  const encoded=Buffer.concat([cipher.update(JSON.stringify({success:true})),cipher.final()]).toString('base64');
  assert.equal(encryption.decryptSchoolPayment({success:false,data:encoded},encrypted.responseKey).success,true);
  const vectorKey='0123456789abcdeffedcba9876543210';assert.equal(sm4.encrypt(Array.from(Buffer.from(vectorKey,'hex')),vectorKey,{padding:'none'}),'681edf34d206965e86b3e94f536e4246');

  for(const kind of ['lighting','ac']) for(const outcome of ['accepted','timeout','wrong-password','unknown']) {
    const h=harness(),auth=h.load('services/auth.ts');await auth.beginLogin('20260001','测试密码123!');
    const room=kind==='lighting'?'01-02--03-04':'01-02--03-05', meter={room,name:kind==='lighting'?'虚构照明电表':'虚构空调电表'};h.memory['zzu.electricity']={account:auth.identity(),meters:{[kind]:meter},samples:[]};
    const pay=h.load('services/electricity-payment.ts');let payments=0,authorizations=0,serverPayload;
    h.wx.request=o=>{
      const path=new URL(o.url).pathname;let data;
      if(path==='/server/auth/host/open'){queueMicrotask(()=>o.success({statusCode:302,header:{Location:'https://ecard.v.zzu.edu.cn/?tid=fixture'},data:''}));return {};}
      if(path==='/server/auth/getToken')data={resultData:{accessToken:'ecard-fixture'}};
      else if(path==='/server/utilities/config')data={success:true,resultData:{payWayList:[{code:'06',name:'余额支付'}],needPwd:true,amtGroupList:[{amt:'10'}]}};
      else if(path==='/server/auth/getEncrypt'){assert.equal(o.data.protocolVersion,2);data={success:true,resultData:{id:'fixture',protocolVersion:2,publicKey}};}
      else if(path==='/server/consume/transaction'){authorizations++;data={success:true,resultData:'transaction-fixture'};}
      else {
        assert.equal(path,'/server/utilities/pay');payments++;
        assert.equal(o.header.transactionId,'transaction-fixture');assert.equal(pay.electricityPaymentRecord().state,'unresolved');
        serverPayload=JSON.parse(sm2.doDecrypt(o.data.params,privateKey,1));assert.equal(serverPayload.password,'FAKE-PAYMENT-PASSWORD');assert.equal(serverPayload.room,room);assert.equal(serverPayload.payCode,'06');assert.equal(serverPayload.amt,'10.00');
        assert.ok(!JSON.stringify(o).includes('FAKE-PAYMENT-PASSWORD'));
        if(outcome==='timeout'){queueMicrotask(()=>o.fail({errMsg:'timeout'}));return {};}
        data=outcome==='accepted'?{success:true}:{success:false,message:outcome==='wrong-password'?'支付密码错误':'学校暂未确认'};
      }
      queueMicrotask(()=>o.success({statusCode:200,data}));return {};
    };
    await assert.rejects(()=>pay.payElectricityBalance(kind,meter,0,'fake'));assert.equal(payments,0);
    await assert.rejects(()=>pay.payElectricityBalance(kind,meter,10,''));assert.equal(authorizations,0);
    if(outcome==='accepted') { const flight=pay.payElectricityBalance(kind,meter,10,'FAKE-PAYMENT-PASSWORD');await assert.rejects(()=>pay.payElectricityBalance(kind,meter,10,'FAKE-PAYMENT-PASSWORD'),/待核对/);assert.match(await flight,/已受理/); }
    else await assert.rejects(()=>pay.payElectricityBalance(kind,meter,10,'FAKE-PAYMENT-PASSWORD'),outcome==='wrong-password'?/密码不正确/:/可能已扣款/);
    assert.equal(payments,1);assert.equal(authorizations,1);assert.ok(!JSON.stringify(h.memory).includes('FAKE-PAYMENT-PASSWORD'));assert.ok(!JSON.stringify(h.secure).includes('FAKE-PAYMENT-PASSWORD'));
    if(outcome==='timeout'||outcome==='unknown'){await assert.rejects(()=>pay.payElectricityBalance(kind,meter,10,'FAKE-PAYMENT-PASSWORD'),/待核对/);assert.equal(payments,1);}
  }
  const ui=harness(), auth=ui.load('services/auth.ts');await auth.beginLogin('20260001','测试密码123!');
  ui.memory['zzu.electricity']={account:auth.identity(),meters:{lighting:{room:'01-02--03-04',name:'虚构照明电表'}},samples:[]};
  const service=ui.load('services/electricity-payment.ts');let submitted=0;
  service.electricityPaymentOptions=async()=>({ways:[{code:'06',name:'余额支付'}],needPassword:true,amounts:['10'],amountInputDisabled:false,hasCustomFields:false});
  service.payElectricityBalance=async()=>{submitted++;return '学校已受理';};ui.load('services/campus.ts').cardBalance=async()=>50;ui.load('services/electricity.ts').queryMeter=async()=>{};
  ui.load('pages/electricity-recharge/electricity-recharge.ts');const p=ui.pages[0],v={...p,data:JSON.parse(JSON.stringify(p.data)),setData(x){Object.assign(this.data,x)}};
  v.onLoad({kind:'lighting'});await v.onShow();assert.equal(submitted,0);v.data.amount='10';v.data.password='FAKE';
  ui.wx.showModal=o=>{assert.match(o.content,/虚构照明电表/);assert.match(o.content,/10.00/);o.success({confirm:false});};await v.pay();assert.equal(submitted,0);assert.equal(v.data.password,'');
  v.data.password='FAKE';ui.wx.showModal=o=>{auth.logout();o.success({confirm:true});};await v.pay();assert.equal(submitted,0);assert.equal(v.data.password,'');v.onHide();
};
