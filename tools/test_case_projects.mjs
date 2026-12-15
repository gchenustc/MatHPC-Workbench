import test from 'node:test';
import assert from 'node:assert/strict';
import {compareResult,projectLibrary,projectsKey,reviewedResult,stableRef,verifySnapshot,limits} from '../web/structure/case-projects.mjs';

const server='A-123',path='/shared/path';
const row={folder:path,name:'OUTCAR',engine:'VASP',step:0,segment:1,count:1,atoms:16,mtime:100,size:512,
    metrics:{energy:{quantity:'TOTEN',value:0,unit:'eV'}},signature:'a'.repeat(64),scf:'converged',
    sourceToken:'opaque',password:'private',raw:'contents',server:'wrong',ended:true};
const record=reviewedResult(server,row,'energy');
function fixture() {
    const data=new Map();
    const storage={getItem:k=>data.get(k) ?? null,setItem:(k,v)=>data.set(k,v)};
    const db=projectLibrary(storage);
    const key=db.save(null,'Si','surface, Si，Si');
    return {storage,db,key,stored:()=>data.get(projectsKey)};
}
test('Project references distinguish servers and paths; no local capability, credential, raw log or missing numeric value',()=>{
    for(const [s,p] of [['local:123',path],['local-source:x',path],['a@host',path],[server,'relative'],[server,'/../dir'],[server,'//other']])
        assert.equal(stableRef(s,p),false);
    assert.equal(stableRef(server,'/'),true);
    assert.equal(reviewedResult(server,row,'pressure'),null);
    assert.equal(reviewedResult(server,{...row,name:'../OUTCAR'},'energy'),null);
    assert.equal(record.value,0);
    const {db,key,stored,storage}=fixture();
    db.add(key,{server,path,password:'secret'});db.add(key,{server,path});db.add(key,{server:'B',path});
    assert.equal(db.projects[0].refs.length,2);
    db.freeze(key,[record],'reference');
    const original=db.projects[0].snapshots[0];
    assert.deepEqual(db.projects[0].tags,['surface','Si']);
    db.save(key,'Si (2)','DFT');db.freeze(key,[record],'recheck');db.remove(key,{server,path});
    assert.deepEqual(projectLibrary(storage).projects[0].snapshots[1],original);
    assert.throws(()=>{db.projects[0].snapshots[1].results[0].value=33;});
    assert.doesNotMatch(stored(),/opaque|private|wrong|contents|secret|sourceToken|password/);
});
test('Unknown/corrupt, oversized, stale or quota-limited storage never overwrites a prior snapshot',()=>{
    const {db,key,stored,storage}=fixture();
    const stale=projectLibrary(storage);
    db.freeze(key,[record],'reference');
    const before=stored();
    assert.throws(()=>stale.delete(key),/stale/);
    assert.throws(()=>db.freeze(key,Array(limits.results+1).fill(record),'overflow'),/full/);
    assert.throws(()=>db.freeze(key,[{...record,server:'local:key'}],''),/invalid/);
    const broken=projectLibrary({...storage,setItem(){throw Error('quota');}});
    assert.throws(()=>broken.delete(key),/quota/);assert.equal(broken.projects.length,1);
    assert.equal(before,stored());
    for(const invalid of ['{',JSON.stringify({projects:[],other:0}),'0'.repeat(limits.chars+1)]) {
        storage.setItem(projectsKey,invalid);
        assert.throws(()=>projectLibrary(storage));assert.equal(stored(),invalid);
    }
});
test('Source, numeric value, basis, convergence, run, missing and unknown evidence remain distinct',()=>{
    const changes=(patch={})=>compareResult(record,[{...row,...patch}]).changes;
    assert.deepEqual(changes(),[]);
    assert.deepEqual(changes({signature:'b'.repeat(64)}),['signature']);
    assert.deepEqual(changes({signature:undefined}),['unverified']);
    assert.deepEqual(changes({metrics:{energy:{...row.metrics.energy,value:1}}}),['value']);
    assert.deepEqual(changes({metrics:{energy:{unit:'Ha',quantity:'Epot',value:1}}}),['basis']);
    assert.deepEqual(changes({metrics:{}}),['unavailable']);
    assert.deepEqual(changes({partial:true,scf:'unknown',step:5,mtime:200}),['file','run','status']);
    for(const patch of [{engine:'CP2K'},{name:'other'},{folder:'/other'},{segment:2}])assert.deepEqual(changes(patch),['missing']);
});
test('On-demand verification reads exact files once per server, isolates offline failures and respects abort',async()=>{
    const snapshot={results:[record,{...record,segment:2},{...record,server:'B'},{...record,server:'C'}]};
    const calls=[],stops=[];
    const api={hasServer:id=>id!=='C',reader:id=>({
        async read(file){calls.push([id,file]);if(id==='B')throw Error('offline');return [row];},
        stop(){stops.push(id);}
    })};
    const controller=new AbortController();
    const report=await verifySnapshot(snapshot,api,controller.signal);
    assert.deepEqual(report.map(x=>x.changes),[[],['missing'],['offline'],['offline']]);
    assert.deepEqual(calls,[server,'B'].map(id=>[id,{folder:path,name:'OUTCAR',engine:'VASP'}]));
    assert.deepEqual(stops,[server,'B']);
    controller.abort();
    await assert.rejects(verifySnapshot(snapshot,api,controller.signal),{name:'AbortError'});
    assert.equal(calls.length,2);
});
test('custom filenames use the frozen parser, not an empty or conflicting filename hint',async()=>{
    for(const engine of ['VASP','CP2K','LAMMPS']){
        const original={...row,name:engine==='LAMMPS'?'OUTCAR.7':'slurm-93251.out',engine};
        const snapshot={results:[reviewedResult(server,original,'energy')]};
        const reread=async returned=>{
            const reads=[];
            const report=await verifySnapshot(snapshot,{hasServer:()=>true,reader:()=>({
                async read(file){reads.push(file);return [returned];},
                stop(){}
            })},new AbortController().signal);
            assert.deepEqual(reads,[{folder:path,name:original.name,engine}]);
            return report[0].changes;
        };
        assert.deepEqual(await reread(original),[]);
        assert.deepEqual(await reread({...original,engine:engine==='VASP'?'CP2K':'VASP'}),['missing']);
        assert.deepEqual(await reread({...original,segment:2}),['missing']);
    }
});
