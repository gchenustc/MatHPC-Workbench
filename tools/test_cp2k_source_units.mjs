import test from 'node:test';
import assert from 'node:assert/strict';
import {cp2kSourceState,readSavedCp2kSource} from '../web/structure/cp2k-analysis-state.mjs';

const version={signature:'checked',size:270,mtime:4};
for (const [format,field,unit] of [['force-xyz','forceUnit','eV/Å'],['velocity-xyz','velocityUnit','m/s']]) {
  const file=cp2kSourceState({path:'synthetic.xyz',format,version,[field]:unit});
  test('CP2K '+format+' restores a manual unit only for the original file revision',async()=>{
    for (const actual of [{...version},{...version,signature:'new'},{...version,size:271},{...version,mtime:5},undefined]) {
      const calls=[],closed=[];
      const read=async(path,role,forceUnit='unknown',_progress,_index,velocityUnit='unknown')=>{
        const item={path,format:role,version:actual,forceUnit,velocityUnit,close:()=>closed.push(item)};
        calls.push(item);
        return item;
      };
      const source=await readSavedCp2kSource(file,read);
      const original=actual?.signature==='checked' && actual.size===270 && actual.mtime===4;
      assert.equal(source.path,file.path);
      assert.equal(source.format,format);
      assert.equal(source[field],original ? unit : 'unknown');
      assert.equal(calls.length,original ? 1 : 2);
      assert.deepEqual(closed,original ? [] : [calls[0]]);
      assert.equal(source,calls.at(-1));
    }
  });
  test('CP2K '+format+' does not attach inferred units as user choices',async()=>{
    const state=cp2kSourceState({format,path:'synthetic.xyz',data:{[field]:unit}});
    const calls=[];
    const restored=await readSavedCp2kSource(state,async(path,role,forceUnit='unknown',_progress,_index,velocityUnit='unknown')=>{
      calls.push(path);
      return {format:role,forceUnit,velocityUnit,version};
    });
    assert.equal(restored[field],'unknown');
    assert.equal(calls.length,1);
  });
}
