import test from 'node:test';
import assert from 'node:assert/strict';
import {computeMsd,fitDiffusion,msdData} from '../web/structure/msd.mjs';
import {parseLammps,parseXyz} from '../web/structure/md.mjs';
import {analysisNote,msdRecord} from '../web/structure/analysis-record.mjs';
import {applyLammpsSettings} from '../web/structure/lammps-settings.mjs';
import {exportStructure} from '../web/structure/index.mjs';

const cell = [[10,0,0],[0,10,0],[0,0,10]];
const atom = (id,element,x,y) => ({id,element,position:[x,y,0]});
const frame = (step,atoms,other = {}) => ({cell,pbc:[true,true,true],units:'angstrom',step,atoms,explicitIds:true,...other});
const source = (list,format = 'extxyz') => ({count:list.length,format,getFrame:i => list[i]});
const settings = {start:0,end:2,dt:1,stepsPerFrame:1,timeBasis:'auto',coordinates:'auto',groups:['all','element','atom'],
    directions:['total','x','y'],elements:[],ids:[],defaultDt:true};

test('MSD keeps physical sampling times for ExtXYZ and CP2K, including initial offsets and irregular intervals',async()=>{
    for(const cp2k of [false,true]){
        const track=parseXyz([100,100.1,100.2,100.45].map((t,i)=>'1\n'+(cp2k
            ? 'i = '+(i*10)+', time = '+t+', E = 0\nHe '+i+' 0 0\n'
            : 'Properties=species:S:1:pos:R:3:id:I:1 step='+i*10+' time_fs='+t+'\nHe '+i+' 0 0 1\n')).join(''));
        const opts={...settings,start:1,end:3,assumeOrder:true,coordinates:'raw',groups:['all'],directions:['total']};
        const result=await computeMsd(track,opts);
        assert.deepEqual([...result.times],[0,.1,.35]);
        assert.deepEqual([...result.channels[0].values],[0,1,4]);
        assert.equal(result.timeSource,cp2k?'cp2k':'extxyz');
        assert.ok(!result.withSteps&&!result.defaultDt);
        const dat=msdData(result,new Set(['all:total'])),note=analysisNote(msdRecord('sample.xyz',result));
        assert.match(dat,/elapsed time from 100\.1 fs/);
        assert.match(dat,/time_fs\tall_total_A2\n0\t0\n0\.1\t1\n0\.35\t4/);
        assert.match(note,/t0=100\.1 fs/);
        for(const text of [dat,note]){
            assert.match(text,cp2k?/CP2K/:/ExtXYZ/);
            assert.doesNotMatch(text,/default|fs\/step|steps\/frame/);
        }
        await assert.rejects(computeMsd(track,{...opts,averageOrigins:true}),/等间隔/);
        const manual={...opts,dt:.5,defaultDt:false,stepsPerFrame:4};
        assert.deepEqual([...(await computeMsd(track,{...manual,timeBasis:'steps'})).times],[0,5,10]);
        assert.deepEqual([...(await computeMsd(track,{...manual,timeBasis:'frames'})).times],[0,2,4]);
    }
});

test('MSD does not silently fill missing timestamps, mix clock sources or average across resets',async()=>{
    const inputs=values=>source(values.map((timeFs,i)=>frame(i*5,[atom(1,'He',i,0)],{timeFs})));
    const equal=await computeMsd(inputs([0,2.5,5]),{...settings,averageOrigins:true});
    assert.deepEqual([...equal.times],[0,2.5,5]);
    assert.deepEqual([...equal.channels[0].values],[0,1,4]);
    for(const [values,reason] of [[[0,undefined,5],/第 2 帧/],[[undefined,2.5,5],/第 1 帧/],[[0,2.5,2.5],/断点/],[[0,2.5,0],/断点/]])
        await assert.rejects(computeMsd(inputs(values),settings),reason);
    const mixed=inputs([0,undefined,5]);
    mixed.getFrame(1).time=2.5;
    await assert.rejects(computeMsd(mixed,settings),/第 2 帧.*来源/);
    assert.deepEqual([...(await computeMsd(mixed,{...settings,timeBasis:'steps'})).times],[0,5,10]);
});

test('manual MSD fit includes both decimal endpoints without rounding measured times',async()=>{
    // Synthetic ballistic motion: x = i, MSDx = i^2. The fitted slope is a
    // regression check, not a physical diffusion coefficient.
    const rows=source([0,1,2,3,4,5].map(i=>frame(i,[atom(1,'Si',i,0)])));
    const options={...settings,groups:['all'],directions:['x'],coordinates:'raw',defaultDt:false,timeBasis:'frames'};
    const selected=new Set(['all:x']);
    const result=await computeMsd(rows,{...options,dt:.1,end:3});
    assert.deepEqual([...result.channels[0].values],[0,1,4,9]);
    const fit=fitDiffusion(result,selected,0,.3);
    assert.equal(fit.points,4);
    assert.equal(fit.end,3*.1);
    assert.ok(Math.abs(fit.fits[0].slope-30)<1e-12);
    assert.equal(fit.fits[0].review,true);
    assert.match(msdData(result,selected,fit),/; 4 points/);
    assert.equal(fitDiffusion(result,selected,.1,.3).points,3);
    assert.equal(fitDiffusion(result,selected,0,.3-1e-12).points,3);
    assert.throws(()=>fitDiffusion(result,selected,.1,.3-1e-12));
    const below=await computeMsd(rows,{...options,dt:.3,end:5});
    assert.equal(fitDiffusion(below,selected,.9,1.5).start,3*.3);
    assert.throws(()=>fitDiffusion(below,selected,.9+1e-12,1.5));
});

test('synthetic MSD: extreme time scales do not turn a finite slope into zero or infinity',async()=>{
    // Hand-checkable numeric stress case, not a physically meaningful time step.
    const frames=[0,1,2].map(i=>frame(i,[atom(1,'Ar',i,0)]));
    const selected=new Set(['all:x']);
    const make=dt=>computeMsd(source(frames),{...settings,dt,defaultDt:false,timeBasis:'frames',
        groups:['all'],directions:['x'],coordinates:'raw'});
    for (const dt of [1e-200,1e200]) {
        const result=await make(dt),fit=fitDiffusion(result,selected,0,2*dt);
        const row=fit.fits[0];
        assert.ok(Math.abs(row.slope*dt-2)<1e-14);
        assert.ok(Math.abs(row.rSquared-12/13)<1e-14);
        assert.doesNotMatch(msdData(result,selected,fit),/Infinity|NaN/);
    }
    const huge=await make(1e-320);
    assert.throws(()=>fitDiffusion(huge,selected,0,2e-320),RangeError);
});

test('MSD fit keeps distinct samples near zero and exact neighboring endpoints',async()=>{
    const selected=new Set(['all:x']);
    const fit=(times,from,to)=>fitDiffusion({times,channels:[{key:'all:x',direction:'x',values:times}]},selected,from,to);
    assert.equal(fit([0,1e-20,2e-20,3e-20],1e-22,3e-20).points,3);
    const adjacent=[0,.1,.2,.3,3*.1,.4,.5];
    assert.equal(fit(adjacent,.1,.3).points,3);
    assert.equal(fit(adjacent,3*.1,.5).points,3);
});

test('MSD validates every requested element after all filters and reports the measured population',async()=>{
    const frames=source([0,1].map(i=>frame(i,[atom(1,'Li',i,0),atom(2,'O',2*i,1)])));
    const options={...settings,end:1,directions:['total']};
    await assert.rejects(computeMsd(frames,{...options,elements:['Li','Og','He']}),/未匹配的元素 · Og, He/);
    await assert.rejects(computeMsd(frames,{...options,elements:['LI','O'],ids:['1'],drift:'mean'}),/未匹配的元素 · O$/);
    const result=await computeMsd(frames,{...options,elements:['LI','li','O']});
    assert.equal(result.channels[0].values[1],2.5);
    assert.deepEqual(result.selection.elements,[['Li',1],['O',1]]);
    const oxygen=msdData(result,new Set(['element:O:total']));
    assert.match(oxygen,/matched atoms: 2 \(Li=1, O=1\)/);
    assert.match(oxygen,/exported groups: element:O=1 \(O=1\)\n/);
    const filtered=await computeMsd(frames,{...options,elements:['Li'],ids:['1'],drift:'mean'});
    assert.equal(filtered.selection.atoms,1);
    assert.match(msdData(filtered,new Set(['all:total'])),/matched atoms: 1 \(Li=1\); ids=1/);
});

test('MSD subtracts the entire system drift before filtering and uses explicit masses', async () => {
    const withMass = (id,element,x,mass) => ({...atom(id,element,x,0),mass});
    const frames = [
        frame(0,[withMass(1,'Li',9,1),withMass(2,'O',4,3)]),
        frame(1,[withMass(2,'O',5,3),withMass(1,'Li',2,1)])
    ];
    const options = {...settings,end:1,groups:['all'],directions:['x'],elements:['Li']};
    const value = async drift => (await computeMsd(source(frames),{...options,drift})).channels[0].values[1];
    assert.equal(await value('none'),9);
    assert.equal(await value('mean'),1);
    assert.equal(await value('mass'),2.25);
    const altered = [frames[0],frame(1,[withMass(1,'Li',2,2),withMass(2,'O',5,3)])];
    await assert.rejects(computeMsd(source(altered),{...options,drift:'mass'}),/质量发生变化/);
});

test('MSD follows IDs across wrapped periodic boundaries and exports selected directional data', async () => {
    const frames = [
        frame(5,[atom(1,'Li',9,1),atom(2,'O',3,2)]),
        frame(8,[atom(2,'O',3,2),atom(1,'Li',1,2)]),
        frame(15,[atom(1,'Li',2,3),atom(2,'O',3,2)])
    ];
    const progress = [];
    const result = await computeMsd(source(frames),settings,{progress:(done,total) => progress.push([done,total])});
    assert.deepEqual([...result.times],[0,3,10]);
    assert.deepEqual(progress,[[1,3],[2,3],[3,3]]);
    const byKey = key => [...result.channels.find(channel => channel.key===key).values].map(n => +n.toFixed(10));
    assert.deepEqual(byKey('all:total'),[0,2.5,6.5]);
    assert.deepEqual(byKey('element:Li:x'),[0,4,9]);
    assert.deepEqual(byKey('atom:1:y'),[0,1,4]);
    assert.deepEqual(byKey('element:O:total'),[0,0,0]);
    const dat = msdData(result,new Set(['element:Li:x','atom:1:y'])).split('\n');
    assert.match(dat[1],/1 fs\/step \(default\)/);
    assert.equal(dat[2],'time_fs\telement_Li_x_A2\tatom_1_y_A2');
    assert.deepEqual(dat[5].split('\t').map(Number).map(n => +n.toFixed(10)),[10,9,4]);
});

test('MSD uses LAMMPS image flags for large crossings and changing tilted cells', async () => {
    const row = (step,lx,xy,x,ix,iy) => [
        'ITEM: TIMESTEP',String(step),'ITEM: NUMBER OF ATOMS','1',
        'ITEM: BOX BOUNDS xy xz yz pp pp pp',`0 ${lx+xy} ${xy}`,'0 10 0','0 10 0',
        'ITEM: ATOMS id element x y z ix iy iz',`8 Li ${x} 1 0 ${ix} ${iy} 0`
    ].join('\n');
    const parsed = parseLammps('ITEM: UNITS\nmetal\n'+row(0,10,1,2,0,0)+'\n'+row(10,12,2,3,2,1)+'\n','lammps-dump');
    const frames = [0,1].map(i => applyLammpsSettings(parsed.getFrame(i)));
    assert.deepEqual(frames[1].atoms[0].unwrappedPosition,[29,11,0]);
    const configured = {...settings,end:1,defaultDt:false};
    const result = await computeMsd(source(frames,'lammps-dump'),{...configured,groups:['all'],directions:['x','y','total']});
    assert.equal(result.positions,'unwrapped');
    assert.deepEqual(result.channels.map(channel => channel.values[1]),[729,100,829]);
    await assert.rejects(computeMsd(source(frames,'lammps-dump'),{...configured,coordinates:'mic'}),/变胞轨迹/);
});

test('LAMMPS MSD follows irregular dump time in ps and keeps reduced time out of physical diffusion conversion',async()=>{
    const frames=[0,.5,2].map((time,i)=>frame(i*100,[atom(1,'Li',i,0)],{lammps:true,time,sourceUnits:'metal',coordinateKind:'unwrapped'}));
    const actual=await computeMsd(source(frames,'lammps-dump'),settings);
    assert.equal(actual.timeSource,'dump');
    assert.deepEqual([...actual.times],[0,500,2000]);
    assert.match(msdData(actual,new Set(['all:total'])),/LAMMPS dump ITEM: TIME/);
    await assert.rejects(computeMsd(source(frames,'lammps-dump'),{...settings,averageOrigins:true}),/等间隔帧/);
    const reduced=await computeMsd(source(frames.map(row=>({...row,sourceUnits:'lj',units:'native'})),'lammps-dump'),settings);
    assert.equal(reduced.timeUnit,'τ');
    assert.deepEqual([...reduced.times],[0,.5,2]);
    assert.match(msdData(reduced,new Set(['all:total'])),/time_tau/);
});

test('An off-grid stage and added final dump retain the actual step differences in MSD',async()=>{
    const rows=[5,6,8,9].map(step=>[
        'ITEM: TIMESTEP',step,'ITEM: NUMBER OF ATOMS',1,'ITEM: BOX BOUNDS pp pp pp','0 10','0 10','0 10',
        'ITEM: ATOMS id element xu yu zu','1 Li '+(step-5)+' 0 0'
    ].join('\n'));
    const dump=parseLammps('ITEM: UNITS\nreal\n'+rows.join('\n')+'\n','lammps-dump');
    const options={...settings,end:3,dt:2,defaultDt:false,groups:['all'],directions:['total']};
    const result=await computeMsd(dump,options);
    assert.deepEqual([...result.times],[0,2,6,8]);
    assert.deepEqual([...result.channels[0].values],[0,1,9,16]);
    await assert.rejects(computeMsd(dump,{...options,averageOrigins:true}),/等间隔帧/);
});

test('LAMMPS MSD requires established timestamps or a confirmed constant step',async()=>{
    const frames=[0,1,2].map(i=>frame(i*50,[atom(1,'Li',i,0)],{lammps:true,sourceUnits:'real',coordinateKind:'unwrapped'}));
    await assert.rejects(computeMsd(source(frames,'lammps-dump'),settings),/确认步长恒定/);
    assert.deepEqual([...(await computeMsd(source(frames,'lammps-dump'),{...settings,dt:2,defaultDt:false})).times],[0,100,200]);
    const withLog=frames.map((row,i)=>({...row,lammpsLogTime:[10,11,15][i],lammpsLogUnits:'real'}));
    const fromLog=await computeMsd(source(withLog,'lammps-dump'),settings);
    assert.deepEqual([...fromLog.times],[0,1,5]);
    assert.equal(fromLog.timeSource,'log');
    await assert.rejects(computeMsd(source([withLog[0],frames[1],withLog[2]],'lammps-dump'),settings),/缺少同一单位制/);
});

test('MSD requires confirmed atom order and uses declared frame spacing for missing steps', async () => {
    const frames = [0,1,2].map(i => frame(undefined,[atom(1,'Li',i,0)],{explicitIds:false,pbc:[false,false,false]}));
    await assert.rejects(computeMsd(source(frames),settings),/原子顺序一致/);
    const result = await computeMsd(source(frames),{...settings,dt:.5,stepsPerFrame:4,assumeOrder:true,ids:['1'],elements:['Li']});
    assert.deepEqual([...result.times],[0,2,4]);
    assert.equal(result.withSteps,false);
    await assert.rejects(computeMsd(source(frames),{...settings,ids:['2'],assumeOrder:true}),/没有匹配原子/);
});

test('fixed export precision align decimal columns and applies to structure formats', () => {
    const f = frame(undefined,[atom(1,'Li',1.125,.25),atom(2,'O',-3,-.03125)]);
    for (const format of ['xyz','extxyz','poscar','cif']) {
        const {text} = exportStructure(f,format,{precision:4});
        const rows = text.trimEnd().split('\n').slice(-2);
        const decimals = row => [...row.matchAll(/\./g)].map(match => match.index);
        assert.deepEqual(decimals(rows[0]),decimals(rows[1]),format);
        assert.equal(rows.every(row => (row.match(/\.[0-9]{4}(?:\s|$)/g) ?? []).length===3),true,format);
    }
    assert.match(exportStructure(f,'xyz',{precision:0}).text,/Li +1 +0 0/);
});
