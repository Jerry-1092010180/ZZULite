const assert = require('node:assert/strict');
module.exports = async function checkStartupCourse(harness) {
  const makeSession = (seconds = 300) => ({account:'20260001',token:'h.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+seconds})).toString('base64url')+'.s',expires:Date.now()+seconds*1000});
  const fixture = h => {
    const local=h.load('services/schedule-cache.ts'),today=local.campusDate(),tomorrow=new Date((local.dayNumber(today)+1)*86400000).toISOString().slice(0,10);
    return {account:'20260001',semester:{id:1,nameZh:'当前学期',startDate:today,endDate:tomorrow},semesters:[],periods:[],updated:Date.now(),sessions:[{id:'next',name:'本机下一节课程',date:tomorrow,week:0,day:0,start:1,end:2,place:'教学楼A101',experiment:false}]};
  };
  const page = (h,path) => {
    h.load(path);const p=h.pages[h.pages.length-1];
    return {...p,data:JSON.parse(JSON.stringify(p.data)),setData(v){Object.assign(this.data,v)}};
  };
  // A five-minute remaining token is still valid, including after cold start.
  const short=harness();short.secure['zzu.session.v1']=makeSession();
  const shortAuth=short.load('services/auth.ts');await shortAuth.ready();assert.equal(shortAuth.identity(),'20260001');assert.ok(short.secure['zzu.session.v1']);
  // Reading encryption state can fail transiently: never erase it, then retry.
  const retry=harness(),saved=makeSession();retry.secure['zzu.session.v1']=saved;
  retry.wx.getStorage=o=>queueMicrotask(()=>o.fail({errMsg:'getStorage:fail temporarily unavailable'}));
  const auth=retry.load('services/auth.ts');await auth.ready();assert.equal(retry.secure['zzu.session.v1'],saved);assert.equal(auth.identity(),'');
  retry.wx.getStorage=o=>queueMicrotask(()=>o.success({data:saved}));await auth.ready();assert.equal(auth.identity(),'20260001');
  // A native callback that never arrives is bounded; late callbacks cannot
  // overwrite a later restoration or turn a timeout into a forced logout.
  const hanging=harness();hanging.secure['zzu.session.v1']=makeSession();let nativeRead;
  hanging.wx.getStorage=o=>{nativeRead=o;};const hangingAuth=hanging.load('services/auth.ts');
  await hangingAuth.ready();assert.ok(hanging.secure['zzu.session.v1']);assert.equal(hangingAuth.identity(),'');
  nativeRead.success({data:hanging.secure['zzu.session.v1']});assert.equal(hangingAuth.identity(),'');
  hanging.wx.getStorage=o=>queueMicrotask(()=>o.success({data:hanging.secure['zzu.session.v1']}));
  await hangingAuth.ready();assert.equal(hangingAuth.identity(),'20260001');
  // A temporarily unsupported client must not destroy an existing encrypted record.
  const older=harness();older.secure['zzu.session.v1']=makeSession();older.wx.getSystemInfoSync=()=>({SDKVersion:'2.20.0'});
  await older.load('services/auth.ts').ready();assert.ok(older.secure['zzu.session.v1']);
  // All server-session outcomes leave the launch course snapshot available.
  for (const outcome of ['expired','401','read-failure']) {
    const h=harness(),cache=fixture(h);h.memory['zzu.schedule.launch']=cache;
    h.memory['zzu.schedule']={broken:true};h.secure['zzu.session.v1']=makeSession(outcome==='expired'?-100:3600);
    if(outcome==='read-failure')h.wx.getStorage=o=>queueMicrotask(()=>o.fail({errMsg:'getStorage:fail temporarily unavailable'}));
    const a=h.load('services/auth.ts');await a.ready();
    if(outcome==='401') {
      const credential=a.token();h.wx.request=o=>queueMicrotask(()=>o.success({statusCode:401,data:{}}));
      await assert.rejects(()=>h.load('services/network.ts').request('https://jwxt.zzu.edu.cn/test','GET',undefined,{Authorization:credential}));
    }
    h.wx.request=()=>{throw Error('Opening courses must not use the network');};
    h.wx.navigateTo=()=>{throw Error('Opening courses must not navigate to login');};
    const home=page(h,'pages/today/today.ts');home.onLoad();home.onShow();
    assert.equal(home.data.featured.name,'本机下一节课程');assert.equal(home.data.featured.time,'08:00–09:40');home.onHide();
    const login=page(h,'pages/login/login.ts');login.onLoad({});login.onShow();
    assert.equal(login.data.featured.name,'本机下一节课程');assert.equal(login.data.showForm,false);login.onHide();login.onUnload();
    assert.equal(h.memory['zzu.schedule.launch'],cache);
    a.logout();assert.equal(h.memory['zzu.schedule.launch'],undefined);
  }
  // Three independent snapshots: primary failure still leaves a usable launch copy.
  const storage=harness(),cache=fixture(storage),local=storage.load('services/schedule-cache.ts');
  storage.wx.setStorageSync=(key,value)=>{if(key==='zzu.schedule')throw Error('one snapshot unavailable');storage.memory[key]=value;};
  local.saveScheduleSnapshot(cache,true);assert.equal(local.todayCache(local.campusDate()).account,cache.account);
  storage.memory['zzu.schedule.active']={broken:true};assert.equal(local.todayCache(local.campusDate()).account,cache.account);
  storage.memory['zzu.schedule']={...cache,account:'other'};assert.notEqual(local.todayCache(local.campusDate()).account,cache.account);
  storage.wx.setStorageSync=()=>{throw Error('quota');};assert.throws(()=>local.saveScheduleSnapshot(cache,true),/无法保存/);
  const reauth=harness();reauth.memory['zzu.schedule.launch']=fixture(reauth);reauth.memory['zzu.schedule']={broken:true};
  await reauth.load('services/auth.ts').beginLogin('20260001','测试密码123!');assert.ok(reauth.memory['zzu.schedule.launch'],'re-login to the same account must preserve the valid backup');
  // Tapping refresh during restoration waits rather than opening a login page.
  const cold=harness();cold.memory['zzu.schedule']=fixture(cold);const a=cold.load('services/auth.ts');let release;
  a.ready=()=>new Promise(resolve=>{release=resolve;});a.identity=()=>'';
  cold.wx.navigateTo=()=>{throw Error('Refresh must not force login');};const schedule=page(cold,'pages/schedule/schedule.ts');schedule.render();
  const pending=schedule.load();assert.equal(schedule.data.busy,true);release();await pending;
  assert.equal(schedule.data.hasCache,true);assert.match(schedule.data.error,/已保存的课表仍可查看/);
};
