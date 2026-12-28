import {strict as assert} from 'node:assert';
import test from 'node:test';
import {buildVaspProject,vaspDefaults,vaspJobs,vaspVersions,potcarInfo} from '../web/structure/vasp-project.mjs';

const frame={units:'angstrom',cell:[[6,0,0],[0,6,0],[0,0,6]],pbc:[true,true,true],
    atoms:[{element:'Fe',position:[0,0,0]},{element:'O',position:[3,3,3]},{element:'Fe',position:[3,0,0]}]};
const build=(settings,pot)=>buildVaspProject(frame,settings,'lattice',pot);
const file=(project,name)=>project.files.find(f=>f.name===name).text;
const error=(settings,issue,subject)=>assert.throws(()=>build(settings),e=>e.issue===issue&&subject.test(e.subject));
const path='0 0 0 ! G\n.5 0 0 ! X';
test('5.4.4 remains the default for every job; new controls are opt-in and files stay separate',()=>{
    assert.equal(vaspVersions[0],'5.4.4');
    for(const job of vaspJobs){
        assert.equal(vaspDefaults(job).version,'5.4.4');
        const p=build({job,path});
        assert.equal(p.compatibility.version,'5.4.4');
        assert.deepEqual(p.files.map(f=>f.name),['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
        assert.equal(file(p,'INCAR'),p.incar);
        assert.equal(file(p,'KPOINTS'),p.k.text);
        assert.doesNotMatch(p.incar,/^\s*(?:ALGO|LASPH|ADDGRID|IVDW|KPOINTS_OPT)\s*=/im);
        assert.match(file(p,'CHECKLIST.txt'),/^MatHPC Workbench • VASP 5\.4\.4\n/);
        assert.equal(file(p,'POTCAR.spec'),'Fe\nO\n');
    }
});
test('6.x-only features cannot leak into a 5.4.4 file via free-form extra tags',()=>{
    for(const additional of [' lh5 = .True. ! yes','lcHargh5 = F','ISIF=8','KPOINTS_OPT=1','LKPOINTS_OPT=T',
        'KPOINTS_OPT_MODE=0','KSPACING_OPT=0.3','LORBIT=14','EFERMI=MIDGAP','ML_LMLFF=T','ML_MODE=train',
        'WANNIER90_WIN=foo','IVDW_NL=2','AMGGAX=0.5','METAGGA=SCANL','GGA=LIBXC','LIBXC1=1','XC=PBE',
        'ALGO=Old Fast','METAGGA=SCAN\nLHFCALC=T','IVDW=13','IVDW=14','IVDW=15','IVDW=263']){
        error({additional},'version',/≥ 6\.\d\.\d \(5\.4\.4\)/);
    }
    assert.doesNotThrow(()=>build({additional:'# LH5=.TRUE.\r\nLASPH = T ! ISIF = 8'}));
});
test('structured fields and custom controls share duplicate and algorithm guards',()=>{
    const p=build({algo:'Fast',lasph:true,addgrid:true,ivdw:'12'});
    for(const line of [/ALGO\s+= Fast/,/LASPH\s+= \.TRUE\./,/ADDGRID\s+= \.TRUE\./,/IVDW\s+= 12/])assert.match(p.incar,line);
    error({algo:'Fast',additional:'algo=Normal'},'duplicate',/ALGO/);
    error({lasph:true,additional:'LASPH=F'},'duplicate',/LASPH/);
    error({ivdw:'11',additional:'IVDW=12'},'duplicate',/IVDW/);
    error({algo:'VeryFast',additional:'LHFCALC=.True.'},'dependency',/VeryFast/);
    error({additional:'LHFCALC=t\nALGO=Veryfast'},'dependency',/VeryFast/);
    assert.throws(()=>build({job:'bands',path,additional:'LHFCALC=T'}),/hybrid/);
    assert.doesNotThrow(()=>build({additional:'LASPH=.TRUE.\nALGO=Normal\nADDGRID=.FALSE.\nIVDW=202'}));
});
test('ISIF=8 is a cell workflow choice from 6.4.1; do not let extras override a preset',()=>{
    for(const version of ['5.4.4','6.4.0'])error({job:'cell',isif:'8',version},'version',/ISIF=8 ≥ 6\.4\.1/);
    for(const version of ['6.4.1','6.4.10','6.5.0']){
        const p=build({job:'cell',isif:8,pressure:1.5,version});
        assert.match(p.incar,/ISIF\s+= 8\n/);assert.match(p.incar,/PSTRESS\s+= 15\n/);
        assert.ok(file(p,'CHECKLIST.txt').includes('VASP '+version));
    }
    assert.match(file(build({job:'cell',isif:4}),'CHECKLIST.txt'),/volume fixed/);
    assert.match(build({job:'relax',isif:'8'}).incar,/ISIF\s+= 2\n/);
    error({version:'6.4.1',additional:'ISIF=8'},'reserved',/ISIF/);
    error({isif:5,job:'cell'},'invalidOption',/ISIF/);
});
test('HDF5 support is independent of the selected release; false is not a dependency',()=>{
    const s={version:'6.2.0',additional:'lh5=.TRUE.\nLCHARGH5=t'};
    error({...s,hdf5:'no'},'dependency',/LH5 → HDF5/);
    const unknown=build(s);
    assert.deepEqual(unknown.compatibility.dependencies,[{name:'HDF5',status:'unknown'}]);
    assert.ok(unknown.warnings.includes('unverifiedHdf5'));
    assert.match(file(unknown,'CHECKLIST.txt'),/HDF5: unverified/);
    assert.ok(!build({...s,hdf5:'yes'}).warnings.includes('unverifiedHdf5'));
    assert.deepEqual(build({...s,additional:'LH5=False',hdf5:'no'}).compatibility.dependencies,[]);
    error({...s,additional:'LH5=0'},'boolean',/LH5/);
});
test('Wannier90 and optional dispersion libraries require independent build evidence',()=>{
    for(const additional of ['LWANNIER90=T','LWANNIER90_RUN=.TRUE.']){
        error({additional,wannier90:'no'},'dependency',/Wannier90/);
        assert.ok(build({additional}).warnings.includes('unverifiedWannier90'));
        assert.equal(build({additional,wannier90:'yes'}).compatibility.dependencies[0].status,'yes');
    }
    for(const [ivdw,version,name] of [[13,'6.2.0','DFT-D4'],[14,'6.4.3','libMBD'],[15,'6.6.0','simple-DFT-D3']]){
        const p=build({ivdw,version});
        assert.deepEqual(p.compatibility.dependencies,[{name,status:'unknown'}]);
        assert.ok(file(p,'CHECKLIST.txt').includes(name+': unverified'));
    }
    error({ivdw:13},'version',/IVDW=13/);
    error({ivdw:14,version:'6.4.2'},'version',/IVDW=14/);
    error({ivdw:53},'invalidOption',/IVDW/);
});
test('r2SCAN extension on 5.4.4 requires patch 4, not a higher release number alone',()=>{
    const additional='METAGGA=R2SCAN';
    error({additional,r2scanPatch:'no'},'dependency',/patch 4/);
    const p=build({additional});
    assert.ok(p.warnings.includes('uncheckedTags'));
    assert.match(file(p,'CHECKLIST.txt'),/patch 4: unverified/);
    assert.equal(build({additional,r2scanPatch:'yes'}).compatibility.dependencies[0].status,'yes');
    error({additional,version:'6.1.0',r2scanPatch:'yes'},'version',/6\.2\.0/);
    assert.deepEqual(build({additional,version:'6.2.0',r2scanPatch:'no'}).compatibility.dependencies,[]);
    assert.ok(build({additional:'METAGGA=SCAN'}).compatibility.sources.includes('https://vasp.at/wiki/METAGGA'));
});
test('MBJ and LMBJ permit fixed-geometry electronics but cannot supply forces to ionic tasks',()=>{
    for(const additional of ['metaGGa = mbJ ! electronic only','METAGGA = LmBj','XC = PE MBJ']){
        const settings={version:'6.5.0',additional};
        for(const job of ['relax','cell','nve','nvt','phonon']){
            assert.throws(()=>build({...settings,job}),e=>e.issue==='metaForce'&&e.field==='extra'&&/MBJ/.test(e.subject));
        }
        for(const job of ['static','dos']){
            const p=build({...settings,job});
            assert.equal(p.compatibility.potentialOnly,true);
            assert.ok(p.warnings.includes('metaEnergy'));
            assert.match(file(p,'CHECKLIST.txt'),/Do not use the total energy or forces/);
            assert.match(p.incar,/^(?:METAGGA|XC)\s+= (?:mbJ|LmBj|PE MBJ)$/m);
        }
    }
    assert.match(build({job:'relax',additional:'METAGGA = SCAN'}).incar,/EDIFFG\s+= -0.02/);
});
test('only known tau-dependent terms block the fixed-density line path before 6.6',()=>{
    const settings={job:'bands',path,version:'6.5.0'};
    for(const additional of ['METAGGA=SCAN','METAGGA=r2scAn','metagga=MbJ','XC=SCAN_X PBE_C','xc=PE tPsS_C']){
        assert.throws(()=>build({...settings,additional}),e=>e.issue==='metaBands'&&e.field==='extra'&&/ICHARG = 11/.test(e.subject));
    }
    error({...settings,version:'5.4.4',r2scanPatch:'yes',additional:'METAGGA=R2SCAN'},'metaBands',/R2SCAN/);
    for(const value of ['SCANL','RSCANL','R2SCANL','OFR2','SREGTM2L','NONE','LIBXC','FUTURE_SCAN']){
        const p=build({...settings,additional:'METAGGA='+value});
        assert.match(p.incar,/ICHARG\s+= 11/);
        assert.ok(!p.compatibility.tauDependent);
        assert.doesNotMatch(file(p,'CHECKLIST.txt'),/TAUCAR/);
    }
    for(const additional of ['METAGGA=FUTURE_SCAN','XC=MGGA_X_SCAN','XC=PE UNRECOGNIZED']){
        const p=build({...settings,additional});
        assert.ok(p.compatibility.unchecked.includes(additional.split('=')[0]));
        assert.ok(!p.compatibility.tauDependent);
    }
});
test('6.6 fixed-density meta-GGA bands require legacy density inputs regardless of output switches',()=>{
    for(const extra of ['','\nLH5 = T','\nLCHARGH5 = T']){
        const p=build({job:'bands',path,version:'6.6.0',hdf5:'yes',additional:'METAGGA = r2ScAn'+extra});
        assert.equal(p.compatibility.tauDependent,true);
        assert.ok(p.warnings.includes('tauBands'));
        assert.ok(!p.warnings.includes('charge'));
        assert.match(p.incar,/METAGGA\s+= r2ScAn/);
        assert.match(p.incar,/LCHARG\s+= \.FALSE\./);
        assert.match(file(p,'CHECKLIST.txt'),/matching CHGCAR and TAUCAR.*vaspwave\.h5 file alone cannot/);
        assert.ok(!p.files.some(f=>['CHGCAR','TAUCAR','vaspwave.h5'].includes(f.name)));
    }
});
test('Known-issue checks match the target version, method and output, without changing INCAR',()=>{
    const checks=(options,key,id,expected)=>{
        const p=build(options);
        assert.equal(p.warnings.includes(key),expected,key+' '+options.version);
        assert.equal(file(p,'CHECKLIST.txt').includes('known issue '+id),expected);
        if(expected)assert.ok(p.compatibility.sources.includes('https://vasp.at/wiki/Known_issues'));
        return p;
    };
    for(const version of ['6.5.0','6.6.0','6.6.1']){
        const opts={version,spin:2,mag:{Fe:'2 -2',O:0},additional:'METAGGA=SCAN\nLKPOINTS_OPT=T',projection:true};
        checks(opts,'metaSpinForce',94,version==='6.6.0');
        checks(opts,'spinOptDos',69,version==='6.6.0');
        checks({...opts,projection:false},'spinOptDos',69,false);
        checks({version,additional:'METAGGA=SCAN'},'metaSpinForce',94,false);
        for(const ivdw of [0,11,12,13])checks({version,ivdw},'d3Coordination',127,version==='6.6.1'&&[11,12].includes(ivdw));
    }
    const optics={optics:true,optBands:64,locpot:'electrostatic'};
    for(const version of ['5.4.4','6.0.0','6.2.0','6.6.1']){
        const p=checks({version,...optics},'hartreeOptics',118,version==='6.2.0'||version==='6.6.1');
        for(const k of ['LVHAR','LOPTICS'])assert.match(p.incar,new RegExp(k+'\\s+= \\.TRUE\\.'));
        checks({version,...optics,locpot:'total'},'hartreeOptics',118,false);
        checks({version,locpot:'electrostatic'},'hartreeOptics',118,false);
        checks({version,dfpt:true,bulkGap:true},'clampedPiezo',119,true);
    }
    for(const version of ['6.4.0','6.4.3','6.6.1'])
        checks({version,additional:'METAGGA=SREGTM2L'},'sregDerivative',108,version!=='6.4.0');
});
test('Meta-GGA availability and output controls apply to named tags as well as compound XC',()=>{
    for(const additional of ['METAGGA=MSPBEL','XC=RMSB86BL','XC=TASK_X PW92_C']){
        error({additional,version:'6.4.3'},'version',/6\.5\.0/);
        assert.ok(build({additional,version:'6.5.0'}).compatibility.tauDependent);
    }
    error({additional:'LTAU=T',version:'6.5.0'},'version',/6\.6\.0/);
    error({additional:'LTAU=unknown',version:'6.6.0'},'boolean',/LTAU/);
    for(const name of ['TAUCAR','TMPCAR'])error({additional:name+'=foo'},'fileTag',new RegExp(name));
});
test('a charge seed for a self-consistent DOS run is not a fixed-density path',()=>{
    for(const version of ['5.4.4','6.5.0','6.6.0']){
        const p=build({job:'dos',version,additional:'METAGGA=SCAN',restart:'charge'});
        assert.match(p.incar,/ICHARG\s+= 1\n/);
        assert.ok(!p.warnings.includes('tauBands'));
        if(version==='6.6.0')assert.match(file(p,'CHECKLIST.txt'),/TAUCAR if present/);
        else assert.doesNotMatch(file(p,'CHECKLIST.txt'),/TAUCAR/);
    }
});
test('KPOINTS_OPT is an external file and optional-driver tags have separate release gates',()=>{
    error({version:'6.3.0',additional:'KPOINTS_OPT=foo'},'fileTag',/KPOINTS_OPT/);
    error({version:'6.4.1',additional:'KPOINTS_OPT_MODE=1'},'version',/6\.5\.0/);
    error({version:'6.5.0',additional:'KSPACING_OPT=0.15'},'version',/6\.6\.0/);
    error({version:'6.5.0',additional:'KPOINTS_OPT_MODE=3'},'integer',/MODE/);
    error({version:'6.3.0',job:'bands',path,additional:'LKPOINTS_OPT=.TRUE.'},'dependency',/regular/);
    const p=build({version:'6.3.0',additional:'LKPOINTS_OPT=T'});
    assert.match(file(p,'CHECKLIST.txt'),/separate KPOINTS_OPT/);
    assert.ok(!p.files.some(f=>f.name==='KPOINTS_OPT'));
});
test('LVACPOTAV requires VASP 6.4.3 and a logical value; earlier releases can still export LOCPOT',()=>{
    for(const version of [undefined,'5.4.4','6.4.2']){
        const base=version ? {version} : {};
        for(const flag of ['.TRUE.','.FALSE.'])
            error({...base,additional:'lvacpotav='+flag},'version',/LVACPOTAV ≥ 6\.4\.3/);
        assert.match(build({...base,additional:'LVHAR=.TRUE.'}).incar,/^LVHAR\s+= \.TRUE\.$/m);
    }
    const supported=build({version:'6.4.3',additional:'lvacpotav=.TRUE.\nLVHAR=.TRUE.\nLDIPOL=.TRUE.\nIDIPOL=3'});
    assert.match(supported.incar,/^LVACPOTAV\s+= \.TRUE\.$/m);
    assert.ok(!supported.compatibility.unchecked.includes('LVACPOTAV'));
    assert.ok(supported.compatibility.sources.includes('https://vasp.at/wiki/LVACPOTAV'));
    assert.ok(supported.compatibility.sources.includes('https://vasp.at/wiki/Changelog#6.4.3'));
    assert.match(build({version:'6.5.0',additional:'LVACPOTAV=.FALSE.'}).incar,/^LVACPOTAV\s+= \.FALSE\.$/m);
    error({version:'6.4.3',additional:'LVACPOTAV=123'},'boolean',/^LVACPOTAV$/);
});
test('unrecognized extension tags are preserved and identified without copying their values to the checklist',()=>{
    const p=build({additional:'Unlisted_Demo = 4444'});
    assert.match(p.incar,/UNLISTED_DEMO\s*= 4444/);
    assert.deepEqual(p.compatibility.unchecked,['UNLISTED_DEMO']);
    assert.ok(p.warnings.includes('uncheckedTags'));
    assert.match(file(p,'CHECKLIST.txt'),/incomplete for: UNLISTED_DEMO/);
    assert.doesNotMatch(file(p,'CHECKLIST.txt'),/4444/);
});
test('reject invalid profiles, malformed values, duplicate assignments and contradictory fields',()=>{
    for(const version of ['5.4','6.4.1\nTAG=1','6.4.1a','6.4.01','6.5',6.4,null,'999.1.1'])
        error({version},'invalidOption',/VASP/);
    error({hdf5:'provided'},'invalidOption',/HDF5/);
    error({lasph:'false'},'boolean',/lasph/);
    for(const additional of ['LHFCALC=nope','A=3;LH5=T','A=3\\','A=3\u2028LH5=T','A="unclosed',
        'IVDW=13.0','NCORE=0','NELMIN=101','ML_MODE=train','LDAUTYPE=5','INCAR=x','POTCAR=x','LASPH=T\nlasph=F'])
        assert.throws(()=>build({additional,version:'6.6.0'}));
});
test('DFT+U fixed density paths require matching d/f LMAXMIX and all per-species vectors',()=>{
    const additional='LDAU=.TRUE.\nLDAUL=2 -1\nLDAUU=4 0\nLDAUJ=0 0';
    error({job:'bands',path,additional,lmax:2},'dependency',/LMAXMIX ≥ 4/);
    assert.match(build({job:'bands',path,additional,lmax:4}).incar,/LDAUL\s+= 2 -1/);
    error({job:'bands',path,additional:additional.replace('=2 -1','=3 -1'),lmax:4},'dependency',/LMAXMIX ≥ 6/);
    error({additional:additional.replace('=2 -1','=2')},'plusU',/LDAUL/);
});
test('only validated POTCAR metadata, never the dataset body or arbitrary path, reaches files',()=>{
    const mock=(label)=>'TITEL = PAW_PBE '+label+' demo\nENMAX = 400\nNEVER_SHARE_123\nEnd of Dataset\n';
    const metadata=potcarInfo(mock('Fe_pv')+mock('O'));
    const p=build({},metadata);
    assert.doesNotMatch(JSON.stringify(p),/NEVER_SHARE_123/);
    assert.equal(file(p,'POTCAR.spec'),'Fe_pv\nO\n');
    assert.throws(()=>build({},metadata.slice().reverse()),/order/);
    for(const value of ['Fe_pv\nNEVER_SHARE_123','Fe/../../foo','Mn_pv'])
        assert.throws(()=>build({},[{...metadata[0],potential:value},metadata[1]]),/potcar/);
});

test('DOS defaults ignore stale bounds; other jobs ignore the entire DOS form',()=>{
    const defaults=vaspDefaults('dos');
    assert.deepEqual([defaults.dosWindow,defaults.emin,defaults.emax],['auto','','']);
    for(const job of vaspJobs){
        const p=build({job,path}),stale=build({job,path,dosWindow:job==='dos'?'auto':'manual',emin:'NaN',emax:''});
        assert.deepEqual(stale.files,p.files);
        assert.doesNotMatch(stale.incar,/^EM(?:IN|AX)\s*=/m);
        assert.deepEqual(stale.dosGrid,job==='dos'?
            {source:'auto',nedos:2001,emin:null,emax:null,step:null,reversed:false}:null);
    }
});

test('manual DOS requires a complete increasing interval, finite signed energies, and a usable grid',()=>{
    const m={job:'dos',dosWindow:'manual',emin:-5,emax:0};
    error({...m,dosWindow:'invalid'},'invalidOption',/^dosWindow$/);
    for(const key of ['emin','emax']){
        for(const invalid of ['',null,undefined,'  ','nan',Infinity,'1D999','1e-400',false,[1],'0;SYSTEM=x','0x2','1 2'])
            error({...m,[key]:invalid},'number',new RegExp('^'+key.toUpperCase()+'$'));
    }
    for(const [emin,emax] of [[0,0],[0,-5],[-1e308,1e308],[0,Number.MIN_VALUE],[1,1+Number.EPSILON]])
        error({...m,emin,emax},'dosOrder',/^EMAX$/);
    for(const nedos of [0,1,'nan',3.5,100001,[2]])error({...m,nedos},'integer',/^NEDOS$/);
    const narrow=build({...m,emin:1,emax:1.0000000000001,nedos:2});
    assert.match(narrow.incar,/^EMAX\s*=\s*1\.0000000000001$/m);
});

test('legacy raw DOS tags retain zero, partial and deliberately reversed ranges without an invented grid',()=>{
    const raw=additional=>build({job:'dos',additional});
    const old=raw('emin = -5 ! signed\nEMAX = 0');
    assert.match(old.incar,/^EMIN\s*= -5\nEMAX\s*= 0$/m);
    assert.deepEqual(old.dosGrid,{source:'additional',nedos:2001,emin:-5,emax:0,step:.0025,reversed:false});
    assert.ok(!old.compatibility.unchecked.includes('EMIN'));
    const partial=raw('EMIN=-2.5D+0');
    assert.equal(partial.dosGrid.emin,-2.5);
    assert.equal(partial.dosGrid.emax,null);
    assert.equal(partial.dosGrid.step,null);
    assert.doesNotMatch(partial.incar,/^EMAX/m);
    const reversed=raw('EMIN = 2\nemax = -8');
    assert.match(reversed.incar,/^EMIN\s*= 2\nEMAX\s*= -8$/m);
    assert.deepEqual(reversed.dosGrid,{source:'additional',nedos:2001,emin:2,emax:-8,step:null,reversed:true});
    assert.ok(reversed.warnings.includes('dosReversed'));
    assert.ok(!reversed.warnings.includes('dosCoarse'));
    assert.match(file(reversed,'CHECKLIST.txt'),/Raw EMIN > EMAX/);
    assert.ok(build({additional:'EMIN=1\nEMAX=0'}).warnings.includes('dosReversed'));
});

test('raw DOS values cannot bypass finite checks, duplicate detection or structured NEDOS',()=>{
    const m={job:'dos',dosWindow:'manual',emin:-5,emax:0};
    for(const key of ['EMIN','EMAX']){
        const subject=new RegExp('^'+key+'$');
        for(const job of ['static','dos'])for(const value of ['nan','-Inf','1D309','3.0e','0x1','1 2'])
            error({job,additional:key+'='+value},'extra',subject);
        error({...m,additional:key.toLowerCase()+'=1'},'duplicate',subject);
        error({additional:key+'=1\n'+key.toLowerCase()+'=2'},'duplicate',subject);
    }
    error({additional:'EMIN=0\nEMAX=0'},'extra',/^EMAX$/);
    error({...m,additional:'nedos=5'},'duplicate',/^NEDOS$/);
    error({...m,additional:'ISMEAR=-5'},'reserved',/^ISMEAR$/);
    error({...m,additional:'SIGMA=.3'},'duplicate',/^SIGMA$/);
    error({smear:-5,additional:'SIGMA=nan'},'number',/^SIGMA$/);
    for(const v of ['1','NaN','2.5','3e1'])error({additional:'NEDOS='+v},'integer',/^NEDOS$/);
});
