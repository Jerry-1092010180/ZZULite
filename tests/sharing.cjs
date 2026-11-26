const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
module.exports = function checkSharing(ts) {
  const root = path.resolve(__dirname, '..');
  const exports = {};
  const menus = [];
  const wx = new Proxy({}, { get(_, key) {
    if (key === 'showShareMenu') return options => menus.push(options.menus);
    throw Error('Sharing accessed unrelated API: ' + String(key));
  }});
  const source = fs.readFileSync(path.join(root, 'miniprogram/services/page-share.ts'), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  vm.runInNewContext(code, {exports, wx});
  const pages = JSON.parse(fs.readFileSync(path.join(root, 'miniprogram/app.json'), 'utf8')).pages;
  const privateContext = {data:{account:'private-account',balance:123.45,token:'secret',orderId:'private-order'}};
  for (const name of ['today','schedule','more','campus','grades','electricity','demo','classrooms']) {
    const sharing = exports.pageSharing(name);
    const friend = sharing.onShareAppMessage.call(privateContext,{from:'button',query:'token=secret'});
    assert.equal(friend.path, '/pages/' + name + '/' + name);
    assert.ok(pages.includes(friend.path.slice(1)));
    assert.ok(fs.existsSync(path.join(root,'miniprogram',friend.imageUrl)));
    const timeline = sharing.onShareTimeline.call(privateContext);
    assert.equal(timeline.query, '');
    assert.equal(timeline.imageUrl, friend.imageUrl);
    assert.ok(!JSON.stringify([friend,timeline]).includes('secret'));
    assert.ok(!JSON.stringify([friend,timeline]).includes('private-order'));
    const page = fs.readFileSync(path.join(root,`miniprogram/pages/${name}/${name}.ts`),'utf8');
    assert.ok(page.includes(`...pageSharing('${name}')`));
    assert.ok(page.includes('enablePageSharing(true)'));
  }
  const entry = exports.shareEntry();
  assert.equal(entry.onShareAppMessage.call(privateContext).path,'/pages/today/today');
  assert.equal(entry.onShareTimeline,undefined);
  for (const name of ['login','recharge-cashier','recharge-test','card-recharge','electricity-recharge']) {
    const page=fs.readFileSync(path.join(root,`miniprogram/pages/${name}/${name}.ts`),'utf8');
    assert.ok(page.includes('...shareEntry()'));
    assert.ok(page.includes('enablePageSharing(false)'));
  }
  exports.enablePageSharing(true); exports.enablePageSharing(false);
  assert.deepEqual(JSON.parse(JSON.stringify(menus)),[['shareAppMessage','shareTimeline'],['shareAppMessage']]);
  for (const name of ['more','demo']) {
    assert.ok(fs.readFileSync(path.join(root,`miniprogram/pages/${name}/${name}.wxml`),'utf8').includes('open-type="share"'));
  }
  return 'PASS: share routes, fixed cover, query exclusion, payment entry isolation, menus and visible share buttons';
};
