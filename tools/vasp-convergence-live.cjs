'use strict';

// RDT_VASP_CONVERGENCE_ONLY=1. Synthetic two-Si static calculations only.
// Supply file bytes, not parsed runs: the renderer, workers, input matching,
// folder scanner, comparisons and DAT export all use the normal entry points.
const meshA='2 4 1',meshB='4 2 1',meshC='4 4 1';
const cases=[
    {id:'ref',cut:600,k:meshC,e:-10,t:-10.010},
    {id:'a',cut:400,k:meshA,e:-10.0015,t:-10.014,force:[.009,.04],pressure:1.31},
    {id:'b',cut:400,k:meshB,e:-9.997},
    // 400 eV / 4x4x1 is deliberately absent.
    {id:'c',cut:500,k:meshA,e:-10,failedScf:true},
    {id:'d',cut:500,k:meshB,e:-10,omitPotential:true},
    {id:'e',cut:500,k:meshC,e:-9.9992,noForces:true},
    {id:'f',cut:600,k:meshA,e:-9.998},
    {id:'g',cut:600,k:meshB,e:-9.99975,pressure:8.25,force:[.06,.08]}
];
const extra=[
    {id:'filled',cut:400,k:meshC,e:-9.999},
    {id:'shifted',cut:400,k:meshC,e:-9.999,shift:0.5},
    {id:'duplicate',cut:400,k:meshC,e:-9.994},
    {id:'moved',cut:400,k:meshC,e:-9.999,moved:true},
    ...['outmove','wrapped','badenergy','badcharge','badcut','hybrid','metagga','badcount','badspin','stalescf']
        .map(id=>({id,cut:400,k:meshC,e:-9.999}))
];
const filename=id=>(extra.some(row=>row.id===id)?'/joint-extra/':'/joint/')+id+'/OUTCAR';
function filesFor({id,cut,k,e,t=e-.01,force=[.03,.04],pressure=1.25,noForces,failedScf,omitPotential,shift=0,moved}){
    const path=filename(id).slice(0,-6);
    const [x,y]=force;
    const forces=noForces?[]:[
        ' external pressure = '+pressure+' kB  Pullay stress = 0.0 kB',
        ' POSITION                                       TOTAL-FORCE (eV/Angst)',
        ' -----------------------',' 0 0 0 '+x+' '+y+' 0',' 1.25 1.25 1.75 '+(-x)+' '+(-y)+' 0',
        ' -----------------------',' total drift: 0 0 0'
    ];
    const lines=[
        'vasp.6.4.2', ' VRHFIN =Si: s2p2',' ions per type = 2',
        ...(omitPotential?[]:[' TITEL  = PAW_PBE Si 05Jan2001']),
        ' LEXCH = PE',' NIONS = 2 IBRION = -1 NSW = 0 ISIF = 2 NELM = '+(failedScf?1:60),
        ' LNONCOLLINEAR = F',' PSTRESS = 0.0',' NELECT = 8.000000',
        ' ENCUT = '+cut+'.0000 EDIFF = 1e-6 ISMEAR = 0 SIGMA = 0.05 ISPIN = 1',
        ' generate k-points for: '+k,' --- Iteration 1( 1) ---',
        ...(failedScf?[]:[' --- aborting loop because EDIFF is reached ---']),
        ...forces,' FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
        ' free  energy TOTEN = '+t.toFixed(8)+' eV',
        ' energy without entropy = '+(2*e-t).toFixed(8)+' energy(sigma->0) = '+e.toFixed(8),
        ' LOOP+: cpu time 1',' General timing and accounting informations for this job:',''
    ];
    let output=lines.join('\n');
    if(id==='outmove')output=output.replace('1.25 1.25 1.75','1.75 1.25 1.75');
    if(id==='wrapped')output=output.replace('1.25 1.25 1.75','6.25 1.25 1.75');
    if(id==='badenergy')output=output.replace('energy(sigma->0) = -9.99900000','energy(sigma->0) = -9.99900000E-');
    if(id==='badcharge')output=output.replace('NELECT = 8.000000','NELECT = 8.0??');
    if(id==='badcut')output=output.replace('ENCUT = 400.0000','ENCUT = 400E+');
    if(id==='hybrid')output=output.replace('LEXCH = PE','LEXCH = PE\n LHFCALC = T\n HFSCREEN = 0.2');
    if(id==='metagga')output=output.replace('LEXCH = PE','LEXCH = PE\n METAGGA = SCAN\n METAGGA= F non-selfconsistent MetaGGA calc.');
    if(id==='badcount')output=output.replace('ions per type = 2','ions per type = 1');
    if(id==='badspin')output=output.replace('ISPIN = 1','ISPIN = 2\n ISPIN = 1');
    if(id==='stalescf')output=output.replace('EDIFF is reached ---','EDIFF is reached ---\n --- Iteration 1( 60) ---');
    return {[path+'OUTCAR']:output,
        [path+'POSCAR']:'Synthetic Si\n1\n5 0 0\n0 5 0\n0 0 7\nSi\n2\nDirect\n0 0 0\n'+(moved?'0.35':'0.25')+' 0.25 0.25\n',
        [path+'KPOINTS']:'regular\n0\nGamma\n'+k+'\n'+shift+' 0 0\n'};
}

module.exports=async({cdp,f,wait,assert,click,clickText,set,sid})=>{
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await exec(async(server,texts)=>{
        const previous=rpc,tokens=new Map();
        const bytes=Object.fromEntries(Object.entries(texts).map(([p,text])=>[p,new TextEncoder().encode(text)]));
        const dirs=[...new Set(Object.keys(bytes).map(path=>path.slice(0,path.lastIndexOf('/'))))];
        let seq=0;
        rpc=async(action,args={},signal)=>{
            signal?.throwIfAborted();
            if(action==='structureClose'&&tokens.delete(args.source))return {closed:true};
            const path=args.path;
            if(args.server!==server||!path?.startsWith('/joint'))return previous(action,args,signal);
            if(action==='list'){
                const entries=path==='/joint'?dirs.filter(dir=>dir.startsWith('/joint/')).map(dir=>({dir:true,name:dir.split('/').at(-1)})):
                    Object.keys(bytes).filter(p=>p.startsWith(path+'/')).map(p=>({dir:false,
                        name:p.split('/').at(-1),size:bytes[p].length,modified:1700000000000}));
                return {path,entries};
            }
            const file=bytes[path];
            if(!file)throw Error('unavailable companion: '+path);
            if(action==='getPosition')return {};
            if(action==='read'&&args.position==='end'){
                const tail=file.slice(-65536);
                return {text:new TextDecoder().decode(tail),offset:file.length-tail.length,
                    length:tail.length,size:file.length,modified:1700000000000};
            }
            if(action==='structureStat'){
                const source=(++seq).toString(16).padStart(64,'0');tokens.set(source,path);
                return {source,size:file.length,mtime:1700000000};
            }
            if(tokens.get(args.source)!==path)throw Error('unexpected access: '+action+' '+path);
            if(action==='structureChunk')return {bytes:file.slice(args.offset,args.offset+args.length)};
            if(action==='structureDigest'){
                const data=await crypto.subtle.digest('SHA-256',file.slice(0,args.length));
                return {hash:Array.from(new Uint8Array(data),n=>n.toString(16).padStart(2,'0')).join('')};
            }
            throw Error('unexpected operation: '+action);
        };
        await loadDir(server,'/joint/ref');
    },sid,Object.assign({},...[...cases,...extra].map(filesFor)));
    await clickText('#fileList .open .fileName','OUTCAR');
    await wait('OUTCAR single static step','document.querySelector(".vout-status")?.textContent.includes("已读取 1 步")');
    const pane='.vout-compare',choose=(label,value)=>set(label,value,pane);
    const compare=label=>clickText(pane+' button',label);
    await clickText('.vout button','多算例对比');
    await choose('比较模式','joint');
    await choose('参数扫描目录','/joint');await compare('扫描目录并读取算例');
    await wait('all comparison cases parsed','document.querySelectorAll(".vout-compare-segment").length==='+cases.length);
    const map='.vout-convergence-map';
    const cell=(cut,k)=>map+' [data-joint-row="'+cut+'"][data-joint-column="'+k.replaceAll(' ','x')+'"]';
    const expectCell=(cut,k,status)=>wait('joint '+cut+' '+k+' '+status,
        'document.querySelector('+JSON.stringify(cell(cut,k))+')?.dataset.status==='+JSON.stringify(status));
    const close=(actual,expected)=>assert.ok(String(actual).trim()&&Math.abs(Number(actual)-expected)<1e-8,
        'expected '+expected+', got '+JSON.stringify(actual));
    const dat=async()=>{
        const n=await cdp.eval('fixture.saves.length');
        await wait('joint comparison metadata finished','[...document.querySelectorAll(".vout-compare button")].some(b=>b.textContent==="导出联合收敛 DAT"&&!b.disabled)');
        await compare('导出联合收敛 DAT');
        await wait('joint DAT saved','fixture.saves.length==='+(n+1));
        const file=await cdp.eval('fixture.saves.at(-1)');
        assert.match(file.name,/vasp-convergence-map\.dat$/);
        const data=file.text.trimEnd().split(/\r?\n/).filter(row=>row&&!row.startsWith('#'));
        const fields=data.shift().split('\t');
        const rows=data.map(row=>Object.fromEntries(row.split('\t').map((v,i)=>[fields[i],v])));
        return {text:file.text,rows,byId:id=>rows.find(row=>row.case===filename(id))};
    };
    await expectCell(600,meshC,'reference');
    await expectCell(400,meshA,'within');
    await expectCell(400,meshB,'outside');
    await expectCell(400,meshC,'missing');
    await expectCell(500,meshA,'unconverged');
    await expectCell(500,meshB,'unknown');
    await expectCell(500,meshC,'unknown');
    await expectCell(600,meshA,'within');
    await expectCell(600,meshB,'within');
    assert.equal(await cdp.eval('document.querySelectorAll(".vout-convergence-map [data-joint-row][data-joint-column]").length'),9);
    const initial=await dat(),a=initial.byId('a'),gap=initial.rows.find(row=>row.status==='missing');
    assert.equal(initial.rows.length,9);
    assert.equal(gap.ENCUT_eV,'400');assert.equal(gap.k_mesh,'4x4x1');assert.equal(gap.energy_eV,'');
    assert.ok(initial.rows.every(row=>row.candidate==='0'),'irregular, incomplete grid has no candidate');
    assert.equal(initial.byId('e').POSITION_vs_POSCAR,'unverified');
    assert.equal(initial.byId('e').energy_eV,'-9.9992');
    assert.equal(initial.byId('e').delta_E_meV_atom,'');
    // Independent hand values: −1.5 meV/cell ÷ 2; norm(9,40)−norm(30,40)
    // in milli-eV/Å; raw OUTCAR 1.31−1.25 kbar. No force-vector subtraction.
    close(a.delta_E_meV_atom,-.75);close(a.delta_Fmax_eV_A,-.009);close(a.delta_pressure_kbar,.06);
    close(initial.byId('b').delta_E_meV_atom,1.5);
    close(initial.byId('f').delta_E_meV_atom,1); // 1.000000000000334 at binary64 precision
    close(initial.byId('g').delta_Fmax_eV_A,.05);close(initial.byId('g').delta_pressure_kbar,7);
    for(const id of ['c','d'])assert.equal(initial.byId(id).delta_E_meV_atom,'');
    assert.match(initial.byId('c').reason,/nelm_reached/);assert.match(initial.byId('d').reason,/potential_missing/);
    for(const key of ['Fmax_eV_A','pressure_kbar','delta_Fmax_eV_A','delta_pressure_kbar'])assert.equal(initial.byId('e')[key],'');
    console.log('PASS VASP joint: 3x3 directory scan; equal-size distinct meshes, missing cell, signed deltas, SCF and evidence guards');

    await choose('ΔFmax 阈值 (eV/Å)',.01);
    await expectCell(500,meshC,'unknown');await expectCell(600,meshB,'outside');
    await choose('ΔFmax 阈值 (eV/Å)','');await expectCell(600,meshB,'within');
    await choose('Δp 阈值 (kbar)',.05);
    await expectCell(500,meshC,'unknown');await expectCell(400,meshA,'outside');
    await choose('Δp 阈值 (kbar)','');await expectCell(400,meshA,'within');
    await choose('能量定义','toten');await expectCell(400,meshA,'outside');
    const free=await dat();close(free.byId('a').delta_E_meV_atom,-2);
    await choose('能量定义','sigma0');
    await choose('基准算例',filename('b'));await expectCell(400,meshB,'reference');
    const reversed=await dat();
    close(reversed.byId('a').delta_E_meV_atom,-2.25);close(reversed.byId('ref').delta_E_meV_atom,-1.5);
    await choose('基准算例',filename('c'));
    await expectCell(400,meshA,'unknown');
    const invalid=await dat();assert.match(invalid.text,/valid_reference=0/);
    assert.ok(invalid.rows.every(row=>!row.delta_E_meV_atom&&row.candidate==='0'),'cannot silently substitute an invalid reference');
    await choose('基准算例',filename('ref'));await expectCell(600,meshC,'reference');
    console.log('PASS VASP joint: sigma0 vs TOTEN, explicit reference changes and rejection of unconverged reference');

    await clickText(pane+' summary','手动输入路径');
    const manually=async(ids,status)=>{
        await exec(value=>{document.querySelector('.vout-compare textarea').value=value;},ids.map(filename).join('\n'));
        await compare('读取对比算例');
        await wait('new paths loaded '+ids.join(','),'document.querySelectorAll(".vout-compare-segment").length==='+(ids.length+1)+
            ' && [...document.querySelectorAll(".vout-compare-segment")].some(node=>node.title==='+JSON.stringify(filename(ids.at(-1)))+')');
        await expectCell(400,meshA,'within');
        if(status)await expectCell(400,meshC,status);
        return dat();
    };
    const full=await manually(['a','f','filled'],'within');
    assert.deepEqual(full.rows.filter(row=>row.candidate==='1').map(row=>row.case),[filename('a')]);
    const wrapped=await manually(['a','f','wrapped'],'within');
    assert.equal(wrapped.byId('wrapped').POSITION_vs_POSCAR,'matched');
    assert.equal(wrapped.byId('a').candidate,'1');
    for(const [id,reason,status] of [['outmove','position_mismatch','conflict'],['badenergy','energy_missing','unknown'],
        ['badcharge','settings_missing','unknown'],['badcut','cutoff_missing',null]]){
        const blocked=await manually(['a','f',id],status),r=blocked.byId(id);
        assert.ok(r.reason.includes(reason),JSON.stringify(r));assert.equal(r.delta_E_meV_atom,'');
        if(id==='outmove')assert.equal(r.POSITION_vs_POSCAR,'mismatch');
        if(id==='badenergy')assert.equal(r.energy_eV,'');
        if(id==='badcut')assert.equal(r.ENCUT_eV,'');
        assert.ok(blocked.rows.every(row=>row.candidate==='0'));
        assert.equal(await cdp.eval('document.querySelectorAll(".vout-convergence-map [data-candidate=true]").length'),0);
    }
    console.log('PASS VASP joint: displaced vs wrapped OUTCAR positions; damaged energy, ENCUT and NELECT tokens');
    for (const [id,reason,status] of [['hybrid','unsupported_model','unknown'],['metagga','unsupported_model','unknown'],
        ['badcount','header_conflict','conflict'],['badspin','header_conflict','conflict'],['stalescf','nelm_reached','unconverged']]) {
        const blocked=await manually(['a','f',id],status),r=blocked.byId(id);
        assert.ok(r.reason.includes(reason),JSON.stringify(r));assert.equal(r.delta_E_meV_atom,'');
        assert.equal(r.energy_eV,'-9.999');
        assert.ok(blocked.rows.every(row=>row.candidate==='0'));
        assert.equal(await cdp.eval('document.querySelectorAll(".vout-convergence-map [data-candidate=true]").length'),0);
    }
    console.log('PASS VASP joint: hybrid, meta-GGA, contradictory counts/settings and stale SCF convergence markers');
    for(const [id,reason] of [['shifted','grid_origin'],['moved','structure_mismatch'],['duplicate','duplicate']]){
        const extras=id==='duplicate'?['filled',id]:[id];
        const blocked=await manually(['a','f',...extras],'conflict');
        assert.ok(blocked.rows.every(row=>row.candidate==='0'));
        for(const name of extras){
            const row=blocked.byId(name);
            assert.equal(row.status,'conflict');assert.ok(row.reason.includes(reason),row.reason);
            assert.equal(row.delta_E_meV_atom,'','incomparable points cannot yield numerical evidence');
        }
    }
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS VASP joint: complete dominated 2x2 candidate; shifted sampling, displaced structure and duplicate conflicts');
};
