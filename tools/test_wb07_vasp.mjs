import assert from 'node:assert/strict';
import test from 'node:test';
import {buildVaspProject,vaspJobs,vaspVersions} from '../web/structure/vasp-project.mjs';
import {vaspExtraLessons,vaspOutputGuide} from '../web/structure/vasp-lessons.mjs';

// Entirely synthetic: no licenses, binary, POTCAR, wave or charge files needed.
const frame={units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,20]],pbc:[true,true,true],
    atoms:[{element:'Fe',position:[1,2,3]},{element:'O',position:[3,3,4]},{element:'Fe',position:[3,4,5]}]};
const path='0 0 0 ! G\n.5 0 0 ! X';
const build=(settings,f=frame)=>buildVaspProject(f,{path,...settings});
const deny=(settings,issue,f=frame)=>assert.throws(()=>build(settings,f),{issue});
const tags=p=>{
    const rows=p.incar.trim().split('\n').map(s=>s.split(/\s*=\s*/));
    const result=Object.fromEntries(rows);
    assert.equal(rows.length,Object.keys(result).length,'INCAR contains no repeated tags');
    return result;
};
const verify=(p,want)=>{
    const map=tags(p);
    for(const [k,v] of Object.entries(want))assert.equal(map[k],v==null?undefined:String(v),k);
};
const check=p=>p.files.find(f=>f.name==='CHECKLIST.txt').text;
const en=p=>vaspOutputGuide(p,(_,v)=>v);
const u={plusU:true,uTable:{O:{l:-1},Fe:{l:2,u:4}}};
const optics={optics:true,optBands:64};

test('Dudarev Ueff follows first occurrence, not object order or site order; spin rows stay aligned',()=>{
    const before=JSON.stringify(frame);
    const p=build({...u,spin:2,mag:{Fe:'2 -2',O:0}});
    assert.equal(JSON.stringify(frame),before);
    assert.match(p.poscar,/\nFe O\n2 1\n/);
    assert.equal(p.files.find(f=>f.name==='POTCAR.spec').text,'Fe\nO\n');
    verify(p,{MAGMOM:'2 -2 1*0',LDAU:'.TRUE.',LDAUTYPE:2,LDAUL:'2 -1',LDAUU:'4 0',LDAUJ:'0 0',LMAXMIX:4});
    const [a,b,c]=frame.atoms;
    verify(build(u,{...frame,atoms:[b,a,c]}),{LDAUL:'-1 2',LDAUU:'0 4'});
    assert.match(check(p),/LMAXMIX = 4/);
    verify(build({...u,job:'bands'}),{LMAXMIX:4,ICHARG:11});
    deny({...u,job:'bands',lmax:2},'dependency');
    deny({...u,uMix:2},'dependency');
    deny({...u,uMix:[6]},'invalidOption');
    for(const [l,mix] of [[0,2],[1,2],[2,4],[3,6]])
        verify(build({...u,uTable:{O:{l:-1},Fe:{l,u:'3.75D+0'}}}),{LMAXMIX:mix,LDAUU:'3.75 0'});
});
test('Missing or stale U table, unchecked channels and invalid strengths cannot generate an INCAR',()=>{
    for(const uTable of [{},{Fe:{l:2,u:4},Ni:{l:-1}},{...u.uTable,Ni:{l:-1}},{O:{l:-1},Fe:{l:[2],u:4}}])
        deny({plusU:true,uTable},'plusUTable');
    deny({plusU:true,uTable:{O:{l:-1},Fe:{l:-1}}},'uInactive');
    for(const value of [0,-1,'',NaN,'1e-900',Infinity,'4\nLDAU=T',[4]])
        deny({plusU:true,uTable:{O:{l:-1},Fe:{l:2,u:value}}},'uStrength');
    verify(build(u),{LDAUU:'4 0'});
});
test('DIPOL is fractional, IDIPOL must select the normal, not necessarily a cubic cell',()=>{
    const skew={...frame,cell:[[4,0,0],[-2,3.5,0],[0,0,20]]};
    const settings={job:'relax',dipoleAxis:'3',dipoleX:0,dipoleY:'.42',dipoleZ:'.99999999999999'};
    verify(build(settings,skew),{LDIPOL:'.TRUE.',IDIPOL:3,DIPOL:'0 0.42 0.99999999999999'});
    deny({...settings,dipoleAxis:1},'slabAxis',skew);
    for(const dipoleAxis of [0,4,[3]])deny({dipoleAxis},'invalidOption');
    for(const dipoleZ of [-.1,1,null,[.5],'','1e-999','NaN',Infinity])deny({...settings,dipoleZ},'slabCenter');
    for(const additional of ['NELECT=25','LMONO=T'])deny({...settings,additional},'slabCharge');
    deny({...settings,job:'cell'},'invalidOption');
    verify(build({dipoleAxis:1,dipoleY:.2}),{IDIPOL:1,DIPOL:'0.5 0.2 0.5'});
});
test('LOCPOT is one of two potentials and the analysis note names the selected quantity',()=>{
    const total=build({locpot:'total'}),electro=build({locpot:'electrostatic'});
    verify(total,{LVTOT:'.TRUE.',LVHAR:null});
    verify(electro,{LVHAR:'.TRUE.',LVTOT:null});
    assert.match(new Map(en(total).outputs).get('LOCPOT'),/exchange-correlation/);
    assert.match(new Map(en(electro).outputs).get('LOCPOT'),/Hartree/);
    deny({locpot:'total',additional:'LVHAR=T'},'locpotConflict');
    deny({additional:'LVTOT=.TRUE.\nLVHAR=.T.'},'locpotConflict');
    verify(build({locpot:'total',additional:'LVHAR=F'}),{LVHAR:'F',LVTOT:'.TRUE.'});
    deny({locpot:'both'},'invalidOption');
});
test('Bader preparation requires legacy CHGCAR and explains the reference without promising charges',()=>{
    deny({job:'dos',aecharge:true},'baderCharge');
    for(const additional of ['LH5=T','LCHARGH5=.TRUE.'])
        deny({version:'6.4.3',hdf5:'yes',additional,aecharge:true},'baderH5');
    const p=build({job:'dos',aecharge:true,writeCharge:true});
    verify(p,{LAECHG:'.TRUE.',LCHARG:'.TRUE.'});
    assert.match(check(p),/AECCAR0 \+ AECCAR2 \(not AECCAR1\)/);
    assert.match(en(p).outputs.flat().join(' '),/AECCAR0 \+ AECCAR2/);
});
test('ELF: one k-point group; do not emit both band parallelism controls',()=>{
    verify(build({elf:true}),{LELF:'.TRUE.',KPAR:1,NPAR:1,NCORE:null});
    verify(build({elf:true,version:'6.2.0'}),{KPAR:1,NPAR:null,NCORE:null});
    verify(build({elf:true,additional:'KPAR=1\nNCORE=2'}),{KPAR:1,NPAR:null,NCORE:2});
    verify(build({elf:true,additional:'NPAR=2'}),{NPAR:2,NCORE:null});
    deny({elf:true,additional:'NCORE=1\nNPAR=1'},'elfSplit');
    deny({elf:true,additional:'KPAR=2'},'elfGroups');
    deny({additional:'LELF=.TRUE.\nKPAR=2'},'elfGroups');
    assert.ok(new Map(en(build({elf:true})).outputs).has('ELFCAR'));
});
test('Independent-particle optics: empty bands supplied by user, DOS shares its existing NEDOS',()=>{
    for(const optBands of ['',null,0,1.5,[3],Infinity])deny({optics:true,optBands},'integer');
    for(const optShift of [0,-1,[.2],'NaN'])deny({...optics,optShift},'number');
    for(const optNedos of [0,1,[2000],100001])deny({...optics,optNedos},'integer');
    const p=build(optics);
    verify(p,{LOPTICS:'.TRUE.',NBANDS:64,CSHIFT:.1,NEDOS:2000});
    assert.ok(p.warnings.includes('optBroadening'));
    assert.ok(!build({...optics,sigma:.005}).warnings.includes('optBroadening'));
    assert.ok(new Map(en(p).outputs).has('OUTCAR · LOPTICS'));
    const dos=build({...optics,job:'dos',nedos:4001,dosWindow:'manual',emin:-10,emax:10});
    verify(dos,{NEDOS:4001,LOPTICS:'.TRUE.'});
    assert.equal(dos.dosGrid.step,.005);
});
test('LOPTICS plus tetrahedra gate applies to additional tags and the preset before 6.3',()=>{
    for(const s of [optics,{additional:'LOPTICS=T'}]){
        for(const version of ['5.4.4','6.0.0','6.2.9'])deny({...s,version,smear:-5},'version');
        for(const version of ['6.3.0','6.4.3'])verify(build({...s,version,smear:-5}),{ISMEAR:-5,SIGMA:null});
    }
});
test('Electronic seeds distinguish required inputs from outputs; no restart files are bundled',()=>{
    for(const [restart,i,j] of [['fresh',0,2],['charge',0,1],['wave',1,0],['both',1,1],['basis',2,0]]){
        const p=build({restart,job:restart==='basis'?'cell':'static',writeWave:false,writeCharge:false});
        verify(p,{ISTART:i,ICHARG:j,LWAVE:'.FALSE.',LCHARG:'.FALSE.'});
        const needs=en(p).needs.join(' ');
        assert.equal(/WAVECAR/.test(needs),i>0);
        assert.equal(/CHGCAR/.test(needs),j===1);
        assert.equal(/Provide a matching CHGCAR/.test(check(p)),j===1);
        assert.equal(/Provide a compatible WAVECAR/.test(check(p)),i>0);
        assert.deepEqual(en(p).exported,['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
    }
    for(const version of ['5.4.4','6.5.0']){
        const needs=en(build({version,restart:'charge',additional:'METAGGA=SCAN'})).needs.join(' ');
        assert.doesNotMatch(needs,/TAUCAR/);
    }
    for(const version of ['6.6.0','6.6.1']){
        const needs=en(build({version,restart:'charge',additional:'METAGGA=SCAN'})).needs.join(' ');
        assert.match(needs,/TAUCAR · Optional seed\./);
    }
    deny({restart:'basis'},'invalidOption');
    deny({restart:'both',job:'bands'},'invalidOption');
    deny({restart:'both',job:'nvt'},'invalidOption');
    deny({restart:'wave',additional:'ICHARG=2'},'reserved');
    verify(build({job:'bands'}),{ICHARG:11,ISTART:null});
});
test('Additional tags cannot be silently replaced; failed settings do not leak into other profiles',()=>{
    for(const [s,additional] of [[u,'LDAUU=4 0'],[u,'LMAXMIX=4'],[{dipoleAxis:3},'DIPOL=0 0 0'],
        [{restart:'charge'},'ISTART=1'],[{aecharge:true},'LAECHG=T'],[{elf:true},'LELF=F'],
        [{locpot:'total'},'LVTOT=F'],[optics,'NBANDS=32'],[optics,'NEDOS=100'],[optics,'CSHIFT=0.01']])
        deny({...s,additional},'duplicate');
    for(const job of vaspJobs){
        if(!['static','dos'].includes(job))
            for(const s of [optics,{elf:true},{aecharge:true},{locpot:'total'}])deny({job,...s},'invalidOption');
        verify(build({job}),{LDAU:null,LDIPOL:null,LVTOT:null,LVHAR:null,LAECHG:null,LELF:null,LOPTICS:null,ISTART:null});
    }
    verify(build({additional:'LDAU=T\nLDAUL=2 -1\nLDAUU=3 0\nLDAUJ=0 0\nNBANDS=55'}),{LDAUU:'3 0',NBANDS:55});
});
test('Combined model and properties remain orthogonal across listed targets and bilingual guides',()=>{
    for(const version of vaspVersions){
        const p=build({...u,...optics,version,elf:true,aecharge:true,locpot:'electrostatic',dipoleAxis:'3',restart:'both'});
        verify(p,{LDAUTYPE:2,LOPTICS:'.TRUE.',LELF:'.TRUE.',LAECHG:'.TRUE.',LVHAR:'.TRUE.',IDIPOL:3,ISTART:1,ICHARG:1});
        assert.equal(new Set(p.compatibility.sources).size,p.compatibility.sources.length);
        const zh=vaspOutputGuide(p,v=>v);
        assert.match(zh.needs.join(' '),/核对结构/);
        assert.match(zh.outputs.flat().join(' '),/电子局域函数/);
        assert.equal(p.poscar,build({}).poscar);
    }
    for(const id of ['LDAU','LDIPOL','LVHAR','LAECHG','LELF','LOPTICS','ISTART']){
        const cards=vaspExtraLessons.filter(c=>c.id===id);
        assert.equal(cards.length,1);
        const card=cards[0];
        assert.ok(card.sources.includes('https://vasp.at/wiki/'+id));
        for(const key of ['title','meaning','system','example','check','version'])
            for(const lang of ['en','zh'])assert.ok(card[key][lang].trim().length>1,id+' '+key+' '+lang);
    }
});
