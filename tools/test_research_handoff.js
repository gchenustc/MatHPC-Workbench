'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const modules=Promise.all(['research-handoff','batch','case-ledger'].map(name=>import('../web/structure/'+name+'.mjs')));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

function sample(){
    const raw={id:'rdt.case.events.v1:["privateHost","/home/privateAccount"]',host:'privateHost',
        job:'92764123.privateHost',account:'privateAccount',path:'C:\\Users\\privateAccount\\project',
        script:'privateScript.sh',artifact:'privateFigure.png',secret:'privateKey',text:'privateText',at:1781337013345};
    const name='OUTCAR.privateHost';
    const point={engine:'VASP',run:2,index:7,line:110,step:4,value:-77.34,signature:'ab'.repeat(32),metric:'toten'};
    return {...raw,truncated:true,entries:[{name},{name:'INCAR'},{name:'POTCAR'},{name:'privateKey'},
        {name:'privateDir.log',dir:true},{name:'privateLink.log',link:true}],
        records:[
            {...raw,name,type:'figure',point},
            {...raw,name,type:'point',point:{...point,metric:'privateMetric'}},
            {...raw,type:'observed',scheduler:'pbs',state:'R'},
            {...raw,type:'submitted',scheduler:'pbs',state:'Q'},
            {...raw,type:'observed',scheduler:'slurm',state:'privateState'},
            {...raw,type:'output',name,engine:'VASP',run:2,step:2,incomplete:true},
            {...raw,type:'input',name:'INCAR',params:{ENCUT:'521',EDIFF:'1e-6',PREC:'Accurate',GGA:'PE',
                LREAL:'.FALSE.',PAIR_STYLE:'privateHost',RUN_TYPE:'privateAccount',ALGO:'/home/privateAccount',
                EPS_SCF:'=HYPERLINK("privateLink")',CUTOFF:'[Ry] 400',PASSWORD:'privatePassword',ISTART:'1\nprivateNote'}},
            {...raw,type:'restart',name:'restart.privateHost',params:{UNITS:'metal',BOUNDARY:'p p f',RUN:'1000'},incomplete:true},
            {...raw,type:'privateEvent',engine:'privateEngine',params:{POTIM:'942448'}}
        ],
        runs:[{...raw,name,engine:'VASP',segment:2,step:4,ended:true,scf:'converged',optimization:'privateLabel',
            metrics:{energy:{quantity:'TOTEN',unit:'eV',value:-77.34},volume:{quantity:'V',unit:'Å³',value:200.5},
                pressure:{quantity:'Pext',unit:'privateUnit',value:313131},
                force:{quantity:'@privateFormula',unit:'eV/Å',value:88919},
                temperature:{quantity:'T',unit:'K',value:Infinity},other:{quantity:'privateQuantity',unit:'K',value:57}},
            curve:{y:[21537],name:'privateCurve'}}]};
}

// Independent read of the stored ZIP members, not an import path for user archives.
async function unpack(files){
    const [,{batchArchive,zipCrc32}]=await modules;
    const zip=Buffer.from(await batchArchive(files).arrayBuffer());
    const decoded=new Map();
    let i=0;
    while(zip.readUInt32LE(i)===0x04034b50){
        assert.equal(zip.readUInt16LE(i+8),0);
        const size=zip.readUInt32LE(i+18),length=zip.readUInt16LE(i+26);
        const name=zip.toString('utf8',i+30,i+30+length),start=i+30+length+zip.readUInt16LE(i+28);
        const bytes=zip.subarray(start,start+size);
        assert.equal(zipCrc32(bytes),zip.readUInt32LE(i+14));
        assert.equal(decoded.has(name),false);
        decoded.set(name,bytes);i=start+size;
    }
    assert.equal(zip.readUInt32LE(i),0x02014b50);
    assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
    assert.equal(zip.readUInt16LE(zip.length-12),decoded.size);
    assert.doesNotMatch(zip.toString('utf8'),/private|92764123|1781337013345|rdt\.case|313131|88919|942448|21537|(?:ab){32}|OUTCAR|INCAR|POTCAR|HYPERLINK/);
    return decoded;
}
test('safe defaults: anonymous provenance, latest queue and run observations, no measurements or inputs',async()=>{
    const [{handoffPreview}]=await modules;
    const draft=handoffPreview(sample());
    const members=await unpack(await draft.files());
    assert.deepEqual([...members.keys()],['report.txt','manifest.json','SHA256SUMS']);
    const data=JSON.parse(members.get('manifest.json'));
    assert.deepEqual(data.evidence.files,{output:1,input:2});
    assert.equal(data.evidence.limited,true);
    assert.deepEqual(data.evidence.events[0],{event:1,type:'figure',file:'F1',engine:'VASP',run:2,step:4,record:8,line:110,metric:'toten'});
    assert.equal(data.evidence.events[1].metric,undefined);
    assert.deepEqual(data.status.map(s=>s.state),['end-marker','R','unknown']);
    assert.equal(data.status[0].step,4);
    assert.equal(data.evidence.events[2].job,data.status[1].job);
    assert.notEqual(data.status[1].job,data.status[2].job);
    assert.equal(data.settings,undefined);assert.equal(data.tables,undefined);
    assert.deepEqual(data.followups,['job','convergence','figure']);
    assert.doesNotMatch(JSON.stringify(data),/ENCUT|-77\.34|200\.5|BOUNDARY/);
});
test('explicit settings and tables round-trip as UTF-8, all file lengths and digests recompute',async()=>{
    const [{handoffPreview}]=await modules;
    const source=sample(),draft=handoffPreview(source,{settings:true,tables:true});
    assert.equal(draft.rejected,6);assert.equal(draft.skippedMetrics,3);
    source.records[6].params.ENCUT='777';
    source.runs[0].metrics.energy.value=777;
    const members=await unpack(await draft.files());
    assert.equal(members.get('report.txt').toString(),draft.text);
    assert.match(draft.text,/科研交接包/);
    const data=JSON.parse(members.get('manifest.json'));
    assert.equal(data.schema,'mathpc.handoff.v1');
    assert.deepEqual(data.settings[0].params,{ENCUT:'521',EDIFF:'1e-6',PREC:'Accurate',GGA:'PE',LREAL:'.FALSE.',CUTOFF:'[Ry] 400'});
    assert.deepEqual(data.settings[1].params,{UNITS:'metal',BOUNDARY:'p p f',RUN:'1000'});
    assert.equal(data.settings[1].partial,true);
    assert.equal(data.tables.length,2);
    assert.equal(data.tables[0].file,data.evidence.events[0].file);
    assert.equal(members.get('results.tsv').toString(),'file\tengine\trun\tstep\tquantity\tvalue\tunit\nF1\tVASP\t2\t4\tTOTEN\t-77.34\teV\nF1\tVASP\t2\t4\tV\t200.5\tÅ³\n');
    assert.deepEqual(data.files.map(f=>f.name),['report.txt','results.tsv']);
    for(const f of data.files){
        assert.equal(f.bytes,members.get(f.name).length);
        assert.equal(f.sha256,digest(members.get(f.name)));
    }
    const sums=[...members].filter(([k])=>k!=='SHA256SUMS').map(([k,bytes])=>digest(bytes)+'  '+k+'\n').join('');
    assert.equal(members.get('SHA256SUMS').toString(),sums);
});
test('deselected groups cannot leak via follow-up checks or files; empty package blocked',async()=>{
    const [{handoffPreview}]=await modules;
    const options={evidence:false,status:false,settings:false,tables:true,followups:false};
    const preview=handoffPreview(sample(),options,true);
    const members=await unpack(await preview.files()),manifest=JSON.parse(members.get('manifest.json'));
    assert.deepEqual(Object.keys(manifest),['schema','tables','runsLimited','files']);
    assert.doesNotMatch(preview.text,/SCF|end-marker|ENCUT|type=|Follow-up checks|J1/);
    assert.match(preview.text,/Research handoff/);
    for(const draft of [handoffPreview({}),handoffPreview(sample(),{...options,tables:false})]){
        assert.equal(draft.empty,true);assert.equal(draft.text,'');await assert.rejects(draft.files(),/Empty/);
    }
});
test('actual case ledger isolation, numeric and preset settings, unknown job status and incomplete output',async()=>{
    const [{handoffPreview},,{recordCase,caseHistory,inputSummary}]=await modules;
    const map=new Map(),storage={get length(){return map.size;},key:i=>[...map.keys()][i],
        setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k),removeItem:k=>map.delete(k)};
    const folder='/home/privateAccount';
    const save=(r,dir=folder)=>assert.ok(recordCase(storage,'privateHost',dir,r));
    save({type:'input',at:1,name:'privateAccount.inp',params:inputSummary('CHARGE -1\nENSEMBLE NVT\nCUTOFF [Ry] 700\nRUN_TYPE privateAccount\nPAIR_STYLE /home/privateAccount').params});
    save({type:'output',at:2,name:'privateAccount.log',engine:'CP2K',run:1,failed:true});
    save({type:'output',at:3,name:'another.log',engine:'VASP',run:6},folder+'/other');
    const preview=handoffPreview({records:caseHistory(storage,'privateHost',folder)},{settings:true});
    const data=JSON.parse((await unpack(await preview.files())).get('manifest.json'));
    assert.equal(data.evidence.events.length,2);
    assert.deepEqual(data.settings[0].params,{CHARGE:'-1',ENSEMBLE:'NVT',CUTOFF:'[Ry] 700'});
    assert.equal(data.status[0].state,'error');
    assert.ok(data.followups.includes('output'));
});
test('last 100 segments retain physical units and disclose truncation',async()=>{
    const [{handoffPreview}]=await modules;
    const runs=Array.from({length:101},(_,i)=>({engine:'LAMMPS',name:'privateHost.log',segment:i+1,
        metrics:{energy:{quantity:'Epot',unit:'kcal/mol/atom',value:-83.1},temperature:{quantity:'T',unit:'K',value:300}}}));
    const draft=handoffPreview({runs},{tables:true},true);
    const data=JSON.parse((await unpack(await draft.files())).get('manifest.json'));
    assert.equal(data.tables.length,200);assert.equal(data.tables[0].run,2);assert.equal(data.tables.at(-1).run,101);
    assert.equal(data.runsLimited,true);assert.match(draft.text,/last 100 runs/);
});
