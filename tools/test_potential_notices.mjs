import assert from 'node:assert/strict';
import test from 'node:test';
import {noteLabels} from '../web/structure/potential-curves.mjs';
import {noticeIndex} from '../web/structure/potential-notices.mjs';

for (const lang of ['zh','en']) test('Potential results keep a short label and the full report interpretation in '+lang,()=>{
  const tr=(zh,en)=>lang==='zh'?zh:en;
  const idx=noticeIndex(tr),full=noteLabels(tr);
  assert.deepEqual([...idx.keys()],Object.keys(full));
  assert.ok(idx.size>=81);
  for(const [key,entry] of idx){
    assert.equal(entry.text,full[key],key);
    assert.ok(entry.label.length>0&&entry.label.length<=(lang==='zh'?20:52),key+' '+entry.label);
    assert.equal(/[\u3400-\u9fff]/u.test(entry.label),lang==='zh',key);
    assert.ok(['risk','value'].includes(entry.tone));
  }
  assert.equal(idx.get('phonon_not_converged').tone,'risk');
  assert.equal(idx.get('ref_sparse').tone,'risk');
  assert.equal(idx.get('ref_electrical').tone,'value');
});
