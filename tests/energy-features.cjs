const assert=require('node:assert/strict');
module.exports=async function checkEnergyFeatures(harness) {
  const h=harness(), history=h.load('services/energy-history.ts'), trend=h.load('services/energy-trend.ts');
  const now=Date.parse('2026-11-25T16:00:00+08:00'), room='01-02--03-04';
  const samples=Array.from({length:5000},(_,i)=>({kind:'lighting',room,at:now-(4999-i)*300000,kwh:100-i/100}));
  const cache={account:'fixture',meters:{lighting:{room,name:'虚构测试电表'}},samples:samples.slice(-1000)};
  history.saveEnergyHistory(cache.account,samples,now);
  assert.equal(history.energySamples(cache,'lighting',now-90*86400000,now).length,5000);
  const exported=JSON.parse(history.exportEnergyHistory(cache));assert.equal(exported.meters[0].samples.length,5000);assert.equal(exported.account,undefined);assert.equal(exported.token,undefined);
  assert.equal(history.energySamples({...cache,account:'another'},'lighting',0,now).length,1000);
  assert.equal(history.energySamples({...cache,meters:{lighting:{room:'different',name:'changed'}}},'lighting',0,now).length,0);
  const dateKeys=Object.keys(h.memory).filter(key=>key.includes('samples.'));assert.ok(dateKeys.length>10);assert.ok(dateKeys.every(key=>JSON.stringify(h.memory[key]).length<100000));
  const line=[{at:now-60*60000,kwh:20},{at:now-55*60000,kwh:19},{at:now-50*60000,kwh:25},{at:now-5*60000,kwh:23}].map(x=>({...x,kind:'lighting',room}));
  const model=trend.energyTrend(line,'hour',now);assert.equal(model.count,4);assert.equal(model.decrease,1);assert.equal(model.points[2].increase,true);assert.notEqual(model.points[1].segment,model.points[2].segment);assert.notEqual(model.points[2].segment,model.points[3].segment);
  assert.equal(trend.trendStart('month',Date.parse('2024-03-31T10:30:00+08:00')),Date.parse('2024-02-29T10:30:00+08:00'));
  assert.equal(trend.energyTrend([{...line[0],at:now+1000}],'day',now).count,0);
  const dense=Array.from({length:1000},(_,i)=>({...line[0],at:now-999000+i*1000,kwh:i===450?1:i===500?90:50}));
  const reduced=trend.energyTrend(dense,'day',now);assert.equal(reduced.points.length,1000);assert.ok(reduced.points.some(p=>p.kwh===1));assert.ok(reduced.points.some(p=>p.kwh===90));
  const curve=h.load('services/energy-curve.ts').energyCurve(model.points);
  assert.equal(curve.length,3);assert.equal(curve[1].increase,true);assert.equal(curve[2].missing,true);
  assert.equal(curve[2].from.x,model.points[2].at);assert.equal(curve[2].to.x,model.points[3].at);
  for(const edge of curve.filter(e=>!e.increase)) {
    for(let step=0;step<=100;step++) {
      const t=step/100, u=1-t, value=u*u*u*edge.from.y+3*u*u*t*edge.control1.y+3*u*t*t*edge.control2.y+t*t*t*edge.to.y;
      assert.ok(value>=Math.min(edge.from.y,edge.to.y)-1e-10 && value<=Math.max(edge.from.y,edge.to.y)+1e-10,'smooth interpolation must not overshoot readings');
    }
  }
  assert.equal(trend.energyTrend([...line,line[0]],'hour',now).points.length,4);
  const before=h.memory[history.HISTORY_PREFIX+'index'];h.wx.setStorageSync=()=>{throw Error('quota')};history.saveEnergyHistory(cache.account,[line[0]],now);assert.match(history.historyNotice(),/未能写入/);assert.equal(h.memory[history.HISTORY_PREFIX+'index'],before);
  h.memory['unrelated']='keep';history.clearEnergyHistory();assert.equal(h.memory.unrelated,'keep');assert.equal(Object.keys(h.memory).filter(key=>key.startsWith(history.HISTORY_PREFIX)).length,0);

  // Fake wall clock verifies cadence and lifecycle without a real 5-minute wait.
  const c=harness(), {EnergyCollector}=c.load('services/energy-collector.ts');let time=now, next=1, calls=0, owner='fixture',enabled=true,fail=false;
  const timers=new Map(), readings={...cache,samples:[],meters:{lighting:{room,name:'light'},ac:{room:'01-02--03-05',name:'ac'}}};
  const collector=new EnergyCollector({ready:async()=>{},owner:()=>owner,read:()=>readings,query:async kind=>{calls++;if(fail)throw Error('offline');readings.samples.push({kind,room:readings.meters[kind].room,at:time,kwh:20});},now:()=>time,setTimer:(callback,delay)=>{const id=next++;timers.set(id,{callback,at:time+delay});return id;},clearTimer:id=>timers.delete(id),enabled:()=>enabled});
  await collector.start();assert.equal(calls,2);assert.equal(collector.state.nextAt,time+300000);
  time+=299999;await collector.collect();assert.equal(calls,2);
  time++;await collector.collect();assert.equal(calls,4);
  collector.stop();assert.equal(timers.size,0);time+=3600000;await collector.collect();assert.equal(calls,4);
  await collector.start();assert.equal(calls,6); // one current sample, no fake backfill
  const release=collector.hold();time+=300000;await collector.collect(true);assert.equal(calls,6);assert.equal(timers.size,0);release();await collector.collect();assert.equal(calls,8);
  enabled=false;collector.replan();assert.equal(timers.size,0);time+=300000;await collector.collect();assert.equal(calls,8);await collector.collect(true);assert.equal(calls,10);
  enabled=true;fail=true;time+=300000;await collector.collect();assert.equal(calls,12);await collector.collect();assert.equal(calls,12);assert.match(collector.state.message,/offline/);
  owner='another';time+=300000;await collector.collect();assert.equal(calls,12);collector.stop();

  const grid=h.load('services/classroom-grid.ts');
  const slots=grid.classroomSlots([{indexNo:1,startTime:800,endTime:845},{indexNo:2,startTime:855,endTime:940}]);
  assert.equal(slots.length,2);const row=grid.roomRow({id:1,nameZh:'虚构教室',roomOccupationInfoVms:[{startTime:830,endTime:900,activityType:'Lesson'}]},slots);assert.ok(row.cells.every(cell=>cell.state==='occupied'));
  const boundary=grid.roomRow({id:1,nameZh:'test',roomOccupationInfoVms:[{startTime:800,endTime:855}]},slots);assert.equal(boundary.cells[1].state,'free');
  assert.ok(grid.roomRow({id:1,nameZh:'test',roomOccupationInfoVms:null},slots).cells.every(cell=>cell.state==='unknown'));
  assert.ok(grid.roomRow({id:1,nameZh:'test',roomOccupationInfoVms:[{startTime:2600,endTime:2700}]},slots).cells.every(cell=>cell.state==='unknown'));
  assert.equal(grid.classroomSlots([])[0].label,'1–2');assert.equal(grid.classroomDates('2026-11-25')[0].date,'2026-11-23');assert.equal(grid.classroomDates('bad').length,0);

  const pageHarness=harness(), auth=pageHarness.load('services/auth.ts');await auth.beginLogin('20260001','测试密码123!');
  const school=pageHarness.load('services/campus.ts');school.campuses=async()=>[{id:1,nameZh:'虚构校区'}];school.buildings=async()=>[{id:2,nameZh:'虚构楼栋'}];school.courseUnits=async()=>[];school.rooms=async()=>({data:[]});
  pageHarness.load('pages/classrooms/classrooms.ts');const definition=pageHarness.pages[0],page={...definition,data:JSON.parse(JSON.stringify(definition.data)),setData(v){Object.assign(this.data,v)}};await page.onShow();
  const pending=[];school.rooms=(building,date,number)=>new Promise(resolve=>pending.push({building,date,number,resolve}));
  const stale=page.query();page.setDate('2026-11-26');assert.equal(pending.length,2);
  pending[1].resolve({data:[{id:12,nameZh:'最新日期的教室',roomOccupationInfoVms:[]}]});await new Promise(resolve=>setImmediate(resolve));assert.equal(page.data.rows[0].id,12);
  pending[0].resolve({data:[{id:11,nameZh:'过时日期的教室',roomOccupationInfoVms:[]}]});await stale;assert.equal(page.data.rows[0].id,12);page.onHide();

  const race=harness(), login=race.load('services/auth.ts');await login.beginLogin('20260001','测试密码123!');
  const electricity=race.load('services/electricity.ts'), original={room:'01-02--03-04',name:'旧电表'};
  race.memory[electricity.ENERGY_KEY]={account:login.identity(),meters:{lighting:original},samples:[]};
  const requests=[];race.wx.request=o=>{
    const path=new URL(o.url).pathname;
    if(path==='/server/auth/host/open')queueMicrotask(()=>o.success({statusCode:302,header:{Location:'https://ecard.v.zzu.edu.cn/?tid=fixture'},data:''}));
    else if(path==='/server/auth/getToken')queueMicrotask(()=>o.success({statusCode:200,data:{resultData:{accessToken:'ecard'}}}));
    else {assert.equal(path,'/server/utilities/account');requests.push(o);}
    return {};
  };
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const oldQuery=electricity.queryMeter('lighting');await flush();assert.equal(requests.length,1);
  race.memory[electricity.ENERGY_KEY].meters.lighting={room:'01-02--03-05',name:'新电表'};
  requests[0].success({statusCode:200,data:{success:true,resultData:{templateList:[{code:'quantity',value:20}]}}});await assert.rejects(()=>oldQuery,/电表已切换/);assert.equal(electricity.readEnergy().meters.lighting.room,'01-02--03-05');
  const first=electricity.queryMeter('lighting',{room:'01-02--03-06',name:'第一次选择'});await flush();
  const second=electricity.queryMeter('lighting',{room:'01-02--03-07',name:'第二次选择'});await flush();
  requests[2].success({statusCode:200,data:{success:true,resultData:{templateList:[{code:'quantity',value:30}]}}});await second;
  requests[1].success({statusCode:200,data:{success:true,resultData:{templateList:[{code:'quantity',value:25}]}}});await assert.rejects(()=>first,/电表已切换/);assert.equal(electricity.readEnergy().meters.lighting.room,'01-02--03-07');

  // Manual refresh must force a fresh read inside the five-minute window,
  // redraw real returned readings, coalesce clicks and preserve failures.
  const manual=harness(),ma=manual.load('services/auth.ts');await ma.beginLogin('20260001','测试密码123!');
  const me=manual.load('services/electricity.ts'),mc=manual.load('services/energy-collector.ts').energyCollector,at=Date.now();
  manual.memory[me.ENERGY_KEY]={account:ma.identity(),meters:{lighting:{room,name:'手动刷新测试电表'}},samples:[{kind:'lighting',room,at:at-60000,kwh:20}]};
  let refreshes=0,complete;
  mc.collect=force=>{assert.equal(force,true);refreshes++;return new Promise(resolve=>{complete=resolve;});};
  manual.load('pages/electricity/electricity.ts');const pd=manual.pages[0],view={...pd,data:JSON.parse(JSON.stringify(pd.data)),setData(v){Object.assign(this.data,v)}};
  view._visible=true;view.render();assert.equal(view.data.trendValue,'20.00');
  const refreshing=view.refresh();await view.refresh();await flush();assert.equal(refreshes,1);assert.equal(view.data.refreshing,true);
  manual.memory[me.ENERGY_KEY].samples.push({kind:'lighting',room,at,kwh:19.5});complete();await refreshing;
  assert.equal(view.data.trendValue,'19.50');assert.equal(view.data.trendModel.count,2);assert.equal(view.data.refreshing,false);
  mc.collect=async()=>{throw Error('读取失败，原记录保留');};await view.refresh();assert.equal(view.data.trendValue,'19.50');assert.equal(view.data.trendModel.count,2);assert.match(view.data.error,/原记录保留/);assert.equal(view.data.refreshing,false);
  manual.wx.navigateTo=()=>{throw Error('Manual refresh must not force login navigation');};ma.invalidateSession();await view.refresh();assert.equal(view.data.trendValue,'19.50');assert.equal(view.data.logged,false);assert.match(view.data.error,/主动连接学校账号/);view.onHide();
};
