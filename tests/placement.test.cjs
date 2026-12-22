'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mapped, insertion, wordDiff } = require('../plugin/placement.js');

test('中文逐字对照，换行、标点和英文均可还原', () => {
  const parts = wordDiff('收起父亲的那双','收起窗边的那双');
  assert.deepEqual(parts.map(p=>[p.kind,p.text]),[
    ['same','收起'],['del','父亲'],['ins','窗边'],['same','的那双'],
  ]);
  for (const [a,b] of [
    ['emoji🙂，a bird.\n','emoji🙂，one bird.\n'],
    ['','甲乙'], ['笼子',''], ['a b c','x y c'],
    ['天'.repeat(2010),'雨'.repeat(2010)],
  ]) {
    const diff = wordDiff(a,b);
    assert.equal(diff.filter(p=>p.kind!=='del').map(p=>p.text).join(''),b);
    assert.equal(diff.filter(p=>p.kind!=='ins').map(p=>p.text).join(''),a);
  }
});

test('空行补段保留空行，句中和选区不补换行', () => {
  const add = (text,i,j=i)=>insertion(text,{from:i,to:j},'新');
  assert.equal(add('甲\n\n乙',2),'\n新\n');
  assert.equal(add('甲乙',1),'新');
  assert.equal(add('甲乙',1,2),'新');
  assert.equal(add('甲\n',2),'\n新');
  assert.equal(add('\n乙',0),'新\n');
  assert.equal(add('',0),'新');
});

test('同字替换也不能跨越选区重认，光标按右侧位置移动', () => {
  const changed = (from,to,len) => ({
    iterChangedRanges: fn=>fn(from,to),
    mapPos: (pos,assoc)=>pos<from || (pos===from && assoc<0) ? pos : pos+len-(to-from),
  });
  assert.equal(mapped({from:2,to:4},changed(2,4,2),'父亲父亲','父亲'),null);
  assert.equal(mapped({from:2,to:2},changed(1,3,0),'父亲',''),null);
  assert.deepEqual(mapped({from:2,to:2},changed(2,2,1),'父亲的',''),{from:3,to:3});
  assert.deepEqual(mapped({from:2,to:4},changed(2,2,1),'父亲和父亲','父亲'),{from:3,to:5});
  assert.deepEqual(mapped({from:2,to:4},changed(4,4,1),'父亲父亲。','父亲'),{from:2,to:4});
});
