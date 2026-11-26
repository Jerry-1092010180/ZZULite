const assert = require('node:assert/strict');
module.exports = function checkAgenda(harness) {
  const h = harness(), { courseAgenda } = h.load('services/course-agenda.ts');
  h.wx.request = () => { throw new Error('Agenda must remain offline'); };
  const lesson = (id, date, start, end, extra = {}) => ({id, name:id, date, start, end, place:'教学楼 A101', week:0, day:0, experiment:false, ...extra});
  const cache = {account:'fixture', semester:{id:1,nameZh:'秋季',startDate:'2026-09-07',endDate:'2027-01-20'},semesters:[],periods:[],updated:1,sessions:[
    lesson('morning','2026-11-25',1,2),lesson('afternoon','2026-11-25',5,6),
    lesson('makeup','2026-11-26',3,4,{week:99,day:1,experiment:true}),
    lesson('unknown','2026-11-25',11,12),
  ]};
  const at = value => courseAgenda(cache,new Date('2026-11-25T'+value+':00+08:00'));
  assert.equal(at('07:59').featured.id,'morning');
  assert.equal(at('08:00').featured.state,'current');
  assert.equal(at('09:40').featured.id,'afternoon');
  assert.equal(at('14:00').featured.state,'current');
  assert.equal(at('15:40').featured.id,'unknown');
  assert.equal(at('15:40').featured.state,'unknown');
  assert.equal(at('15:40').finished.length,2);
  cache.sessions = cache.sessions.filter(s=>s.id!=='unknown');
  const evening=at('23:59');
  assert.equal(evening.featured.id,'makeup');assert.equal(evening.featured.dateLabel,'明天 · 周四');
  assert.equal(evening.total,2);assert.equal(evening.remaining.length,0);
  assert.equal(courseAgenda(cache,new Date('2026-11-25T16:00:00Z')).featured.id,'makeup');
  assert.equal(courseAgenda(cache,new Date('2026-11-26T11:50:00+08:00')).featured,null);
  cache.sessions=[lesson('grid','',1,2,{week:12,day:5})];
  assert.equal(at('16:00').featured.occurrenceDate,'2026-11-27');
  cache.sessions=[lesson('invalid','2026-02-30',1,2)];assert.equal(at('16:00').featured,null);
  cache.sessions=[lesson('future-unknown','2026-11-26',11,12)];assert.equal(at('16:00').featured.id,'future-unknown');assert.equal(at('16:00').featured.state,'unknown');
  cache.sessions=[lesson('past','',1,2,{week:1,day:1})];assert.equal(at('16:00').featured,null);
  cache.sessions=[lesson('outside','',1,2,{week:90,day:1})];assert.equal(at('16:00').featured,null);
  assert.equal(courseAgenda(null).featured,null);
  cache.sessions=[lesson('clock','2026-11-25',1,2,{startTime:'2026-11-25T09:05:00+08:00',endTime:'10:55'})];
  assert.equal(at('09:40').featured.state,'current');assert.equal(at('09:40').featured.time,'09:05–10:55');
  assert.equal(at('10:55').finished.length,1);
  assert.equal(h.requests.length,0);
};
