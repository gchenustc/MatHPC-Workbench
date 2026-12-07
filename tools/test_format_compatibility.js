// Run with Node 22+ using node --test tools/test_format_compatibility.js.
// Test data are synthetic. Assertions use physical values and provenance, not just parse success.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure,exportStructure} from '../web/structure/index.mjs';
import {openVaspStream} from '../web/structure/vasp-stream.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';
import {readCp2kInput,expandCp2kInput,cp2kInitialSource,cp2kOutputSchedule} from '../web/structure/cp2k-input.mjs';
import {parseCp2k} from '../web/structure/cp2k-output.mjs';
import {cp2kView} from '../web/structure/cp2k-series.mjs';
import {cp2kTimeline} from '../web/structure/cp2k-timeline.mjs';

const lines=(...rows)=>rows.flat().join('\n')+'\n';
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8, String(actual)+' differs from '+expected);
const auditedGap=reason=>process.env.RDT_STRICT_FORMAT_AUDIT==='1' ? {} : {todo:reason};
function byteReader(text) {
    const bytes=Buffer.from(text,'utf8');
    return {size:bytes.length,read:async (offset,length)=>{
        assert.ok(offset>=0 && length>0 && offset+length<=bytes.length);
        return bytes.subarray(offset,offset+length);
    }};
}
const vaspHeader=(scale='1',species='Si O',counts='1 1')=>
    ['Synthetic structure',scale,'2 0 0','1 3 0','0 0 4',species,counts];
const poscar=lines(vaspHeader(),'Selective dynamics','Direct','.25 .5 .75 T F T','0 0 0 F F F');
const xdat=(step,header=vaspHeader(),coords=['.25 .5 .75','0 0 0'])=>
    lines(header,'Direct configuration= '+step,coords);
const xyzA=lines('2','','Si 0 0 0','O 1 2 3');
const xyzB=lines('1','i = 2, time = 1.0, E = -2.8','He -2D0 3.25 +4');
const extCell='Lattice="4 0 0 1 5 0 0 0 6" pbc="T F T"';
const extA=lines('2',extCell+' Properties=id:I:1:species:S:1:pos:R:3:move_mask:L:3:tag:S:1 step=4',
    '20 O 0 0 0 T F T oxygen','4 Si 1 2 3 F F F silicon');
const dumpFrame=(step,box,columns,data)=>lines('ITEM: TIMESTEP',step,'ITEM: NUMBER OF ATOMS',data.length,
    'ITEM: BOX BOUNDS '+box[0],box.slice(1),'ITEM: ATOMS '+columns,data);
const box=['pp pp ff','-1 7','0 8','2 10'];
const dumpA=dumpFrame(10,box,'id element xs ys zs ix iy iz fx fy fz',
    ['8 O .25 .5 .25 1 0 0 1 2 3','2 Si 0 0 0 0 0 0 0 0 0']);
const dumpB=dumpFrame(0,box,'element z y x id fx fy fz',['Si 2 0 -1 2 0 0 0','O 4 4 1 8 2 0 0']);
const sampleData=lines('Water test # units=real','','2 atoms','2 atom types','1 bonds','1 bond types',
    '-1 7 xlo xhi','0 8 ylo yhi','2 10 zlo zhi','','Masses','','1 15.999 # O','2 1.008 # H',
    '','Atoms # full','','10 8 1 -.4 1 2 3 1 0 0','3 8 2 .4 2 2 3 0 0 0',
    '','Bonds','','1 1 10 3','','Velocities','','3 0 1 0','10 1 0 0');
const cif=lines('data_first','_CELL_LENGTH_A 5.000(10)','_cell_length_b 6','_cell_length_c 7',
    '_cell_angle_alpha 90','_cell_angle_beta 90','_cell_angle_gamma 90',"_space_group_name_H-M_alt 'P 1'",
    '_audit_creation_method',';manually edited', 'two lines', ';', 'loop_', '_atom_site_label',
    '_atom_site_fract_z','_atom_site_type_symbol','_atom_site_fract_y','_atom_site_fract_x','_atom_site_occupancy',
    "'Si_a' .5 Si 0 .2 1.0(2) # comment","O1 .25 O .5 0 1");
function pdbAtom(id,x,{alt=' ',occ=1}={}) {
    return 'ATOM  '+String(id).padStart(5)+'  C1 '+alt+'GLY A   1    '+
        [x,2,3].map(n=>n.toFixed(3).padStart(8)).join('')+occ.toFixed(2).padStart(6)+' 10.00           C';
}
const cryst='CRYST1    7.000    8.000    9.000  90.00  90.00  90.00 P 1           1';
const model=(serial,...atoms)=>lines('MODEL     '+String(serial).padStart(4),atoms,'ENDMDL');
const cp2kCoord=(coord,{cell='ABC 8 10 12',motion=[]}={})=>lines('&FORCE_EVAL','&SUBSYS','&CELL',
    cell,'PERIODIC XY','&END CELL','&COORD',coord,'&END COORD','&KIND oxygen_site','ELEMENT O','&END KIND',
    '&END SUBSYS','&END FORCE_EVAL',motion);
const cp2kLog=(print,ensemble,observations,tail=[])=>lines(
    ' **** PROGRAM STARTED AT 2026-01-01',' CP2K| version string: CP2K version 9.1',
    ' GLOBAL| Project name audit',' GLOBAL| Run type MD',' GLOBAL| Global print level '+print,
    ' MD_PAR| Ensemble type '+ensemble,' MD_PAR| Coordinates 2 coordinates-no-extension',
    observations.flatMap(([step,time,energy])=>[' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: '+energy,
        ' MD| Step number '+step,' MD| Time [fs]    '+time,' MD| Potential energy [hartree]    '+energy+'    -3',
        ' MD| *******']),tail);
const enerHeader='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]';
const logSource=(data,key='log')=>({data,key,name:key,run:0});

test('C01 POSCAR accepts hand edits with BOM, CRLF, exponent spellings and lattice-axis flags',()=>{
    const input='\uFEFF'+poscar.replace('.25 .5 .75 T F T','2.5D-1\t5e-1 0.750 T F T').replaceAll('\n','\r\n');
    const frame=parseStructure(input,'poscar').getFrame(0);
    assert.deepEqual(frame.atoms.map(atom=>atom.element),['Si','O']);
    assert.deepEqual(frame.atoms[0].position,[1,1.5,3]);
    assert.deepEqual(frame.atoms.map(atom=>atom.movable),[[true,false,true],[false,false,false]]);
});

test('C02 POSCAR equivalent direct and Cartesian inputs with anisotropic scaling',()=>{
    const a=parseStructure(lines(vaspHeader('2 3 4'),'Direct','.25 .5 .75','0 0 0'),'poscar').getFrame(0);
    const b=parseStructure(lines(vaspHeader('2 3 4'),'Cartesian','1 1.5 3','0 0 0'),'poscar').getFrame(0);
    assert.deepEqual(a.atoms,b.atoms);
    assert.deepEqual(a.atoms[0].position,[2,4.5,12]);
    assert.deepEqual(a.cell,[[4,0,0],[2,9,0],[0,0,16]]);
});

test('C03 negative POSCAR scale specifies a target volume',()=>{
    const frame=parseStructure(lines(vaspHeader('-192'),'Direct','.25 .5 .75','0 0 0'),'poscar').getFrame(0);
    near(frame.cell[0][0]*frame.cell[1][1]*frame.cell[2][2],192);
    assert.deepEqual(frame.atoms[0].position,[2,3,6]);
});

test('C04 structure format guards reject binary data, wrong formats and invalid selective flags',()=>{
    assert.throws(()=>parseStructure('abc\0def','xyz'),/文本结构/);
    assert.throws(()=>parseStructure(poscar,'xyz'),/atom count/i);
    assert.throws(()=>parseStructure(poscar.replace('T F T','T ? T'),'poscar'),/selective|flag/i);
});

test('C05 concatenated XDATCAR preserves each header after cell and species changes',async()=>{
    const data=xdat(19)+xdat(1,vaspHeader('2','Li F','2 1'),['.25 .5 .75','0 0 0','.125 0 .5']);
    const local=parseStructure(data,'xdatcar'), streamed=await openVaspStream(byteReader(data));
    assert.equal(local.count,2);
    assert.equal(streamed.count,2);
    assert.deepEqual(await streamed.getFrame(0),local.getFrame(0));
    assert.deepEqual(await streamed.getFrame(1),local.getFrame(1));
    assert.equal((await streamed.getFrame(1)).step,1);
    assert.deepEqual((await streamed.getFrame(1)).atoms.map(atom=>atom.element),['Li','Li','F']);
    assert.deepEqual((await streamed.getFrame(1)).atoms[0].position,[2,3,6]);
});

test('C06 XDATCAR unfinished tail is excluded, malformed interior rows are rejected',async()=>{
    const data=xdat(3)+xdat(5).replace(/0 0 0\n$/,'1.2E+');
    for(const source of [parseStructure(data,'xdatcar'),await openVaspStream(byteReader(data))]){
        assert.equal(source.count,1);
        assert.match(source.warnings.join(' '),/incomplete/i);
    }
    const broken=xdat(3).replace('.25 .5 .75','.25 rubbish .75')+xdat(5);
    assert.throws(()=>parseStructure(broken,'xdatcar'));
    await assert.rejects(openVaspStream(byteReader(broken)));
});

test('C07 POSCAR rejects two complete structures concatenated without a trajectory format',()=>{
    const edited=poscar.replace('Synthetic structure','Another valid POSCAR').replace('.25 .5 .75','.3 .5 .75');
    assert.throws(()=>parseStructure(poscar+edited,'poscar'),/unexpected POSCAR data|trailing|拼接/i);
});

test('C08 POSCAR precision and partial flags survive export, and basis conversion is guarded',()=>{
    const frame=parseStructure(poscar,'poscar').getFrame(0);
    frame.atoms[0].position=[.6,1.5,3];
    const write=exportStructure(frame,'poscar',{constraintBasis:'lattice',precision:5});
    assert.match(write.text,/0\.05000\s+0\.50000\s+0\.75000\s+T\s+F\s+T/);
    const read=parseStructure(write.text,'poscar').getFrame(0);
    assert.deepEqual(read.atoms[0].position,frame.atoms[0].position);
    assert.deepEqual(read.atoms[0].movable,frame.atoms[0].movable);
    assert.throws(()=>exportStructure(frame,'extxyz',{constraintBasis:'lattice'}),/坐标基/);
    assert.match(exportStructure(frame,'xyz').warnings.join(' '),/晶胞.*固定/);
});

test('C09 plain XYZ sorts no atoms and preserves edited coordinates when frames change atom count',async()=>{
    const text=xyzA+xyzB;
    const s=await openMdStream({...byteReader(text),format:'xyz'}), a=parseStructure(text,'xyz');
    assert.equal(s.count,2);
    for (let i=0;i<2;i++) assert.deepEqual((await s.getFrame(i)).atoms,a.getFrame(i).atoms);
    assert.deepEqual(a.getFrame(1).atoms[0].position,[-2,3.25,4]);
    assert.equal(a.getFrame(0).cell,null);
    assert.equal(a.getFrame(1).atoms[0].element,'He');
});

test('C10 ExtXYZ handles independently reordered schema and keeps property warnings',async()=>{
    const extB=lines('2',extCell+' Properties=species:S:1:pos:R:3:id:I:1:move_mask:L:3 step=7',
        'Si 1 2 3 4 F F F','O 0 0 0 20 T F T');
    const s=await openMdStream({...byteReader(extA+extB),format:'xyz'});
    const first=await s.getFrame(0), second=await s.getFrame(1);
    assert.equal(first.step,4);assert.equal(second.step,7);
    assert.deepEqual(first.cell,[[4,0,0],[1,5,0],[0,0,6]]);
    assert.deepEqual(first.pbc,[true,false,true]);
    assert.deepEqual(first.atoms.map(atom=>atom.id),[20,4]);
    assert.deepEqual(second.atoms.map(atom=>atom.id),[4,20]);
    assert.deepEqual(first.atoms[0].movable,[true,false,true]);
    assert.match((first.losses ?? []).join(' '),/tag/i);
});

test('C11 ExtXYZ rejects duplicate IDs, malformed schemas and singular lattices',()=>{
    assert.throws(()=>parseStructure(extA.replace('4 Si','20 Si'),'xyz'),/duplicate atom ID/i);
    assert.throws(()=>parseStructure(extA.replace(':pos:R:3',':pos:S:3'),'xyz'),/invalid schema/i);
    assert.throws(()=>parseStructure(extA.replace('4 0 0 1 5 0 0 0 6','4 0 0 1 0 0 0 0 6'),'xyz'),/cell|lattice/i);
});

test('C12 LAMMPS dump handles restarts, column reorder and explicit image flags',async()=>{
    const text='ITEM: UNITS\nmetal\n'+dumpA+'ITEM: UNITS\nreal\n'+dumpB;
    const parsed=parseStructure(text,'lammps-dump');
    const streamed=await openMdStream({...byteReader(text),format:'lammps-dump'});
    for (const source of [parsed,streamed]) {
        assert.equal(source.count,2);
        const a=await source.getFrame(0), b=await source.getFrame(1);
        assert.equal(a.step,10);assert.equal(b.step,0);
        assert.deepEqual(a.pbc,[true,true,false]);
        assert.deepEqual(a.atoms.map(atom=>atom.id),[2,8]);
        assert.deepEqual(a.atoms[1].position,[1,4,4]);
        assert.deepEqual(a.atoms[1].unwrappedPosition,[9,4,4]);
        assert.deepEqual(b.atoms[1].position,[1,4,4]);
        assert.equal(a.forceUnit,'eV/Å');assert.equal(b.forceUnit,'kcal/(mol·Å)');
    }
});

test('C13 restricted triclinic LAMMPS bounding box and scaled positions use the actual tilted vectors',()=>{
    const box=['xy xz yz pp pp pp','-3 9 2','0 7 -1','1 7 1'];
    const frame=parseStructure(dumpFrame(1,box,'id element xs ys zs',['7 Al .5 .5 .5']),'lammps-dump').getFrame(0);
    assert.deepEqual(frame.origin,[-2,0,1]);
    assert.deepEqual(frame.cell,[[9,0,0],[2,6,0],[-1,1,6]]);
    assert.deepEqual(frame.atoms[0].position,[3,3.5,4]);
});

test('C14 LAMMPS refuses duplicate IDs and missing coordinate components',async()=>{
    const duplicate=dumpA.replace('2 Si','8 Si'), wrong=dumpA.replace('xs ys zs','xs ys q');
    for(const text of [duplicate,wrong]){
        assert.throws(()=>parseStructure(text,'lammps-dump'),/duplicate|triplet/i);
        await assert.rejects(openMdStream({...byteReader(text),format:'lammps-dump'}),/duplicate|triplet/i);
    }
});

test('C15 LAMMPS data round-trips ID, charge, molecule, box and edited coordinates with topology warning',()=>{
    const a=parseStructure(sampleData,'lammps-data').getFrame(0);
    const o=a.atoms.find(atom=>atom.id===10);
    assert.equal(o.charge,-.4);assert.equal(o.moleculeId,8);assert.equal(o.mass,15.999);
    assert.deepEqual(o.imageFlags,[1,0,0]);assert.deepEqual(o.velocity,[1,0,0]);
    o.position[0]=1.25;
    const write=exportStructure(a,'lammps-data',{precision:6});
    assert.match(write.warnings.join(' '),/Bonds|拓扑/);
    const b=parseStructure(write.text,'lammps-data').getFrame(0);
    assert.deepEqual(b.origin,a.origin);
    assert.deepEqual(b.cell,a.cell);
    assert.deepEqual(b.atoms.map(atom=>atom.id),a.atoms.map(atom=>atom.id));
    const restored=b.atoms.find(atom=>atom.id===10);
    assert.deepEqual(restored.position,[1.25,2,3]);
    assert.equal(restored.moleculeId,8);
    assert.equal(restored.charge,-.4);
    assert.equal(restored.mass,15.999);
    assert.deepEqual(restored.velocity,[1,0,0]);
    assert.deepEqual(restored.imageFlags,[1,0,0]);
    assert.deepEqual(b.pbcKnown,[false,false,false]);
    assert.throws(()=>exportStructure(a,'extxyz'),/未知周期边界/);
    assert.throws(()=>parseStructure(sampleData+sampleData,'lammps-data'),/repeated|invalid/i);
});

test('C16 CIF retains geometry with edited uncertainty, tag case, row order and quoted fields',()=>{
    const parsed=parseStructure(cif,'cif').getFrame(0);
    assert.deepEqual(parsed.atoms.map(atom=>atom.element),['Si','O']);
    near(parsed.atoms[0].position[0],1);near(parsed.atoms[0].position[2],3.5);
    near(parsed.atoms[1].position[1],3);
    const read=parseStructure(exportStructure(parsed,'cif',{precision:6}).text,'cif').getFrame(0);
    near(read.atoms[0].position[0],1);near(read.atoms[1].position[2],1.75);
});

test('C17 valid multi-block CIF and fractional occupations are explicitly outside single ordered-structure import',()=>{
    assert.throws(()=>parseStructure(cif+cif.replace('data_first','data_second'),'cif'),/one CIF data block/i);
    assert.throws(()=>parseStructure(cif.replace('.2 1.0(2)','.2 .5'),'cif'),/occupancy|disorder/i);
    assert.throws(()=>parseStructure(cif.replace("_space_group_name_H-M_alt 'P 1'","_space_group_name_H-M_alt 'P 1'\n_space_group_IT_number 2"),'cif'),/conflicting/i);
});

test('C18 PDB preserves model boundaries, CRYST1, edited positions and selects the explicit higher occupancy',()=>{
    const text=lines(cryst)+model(1,pdbAtom(1,2,{alt:'A',occ:.4}),pdbAtom(2,3,{alt:'B',occ:.6}))+model(2,pdbAtom(3,4))+lines('END');
    const source=parseStructure(text,'pdb');
    assert.equal(source.count,2);assert.equal(source.getFrame(1).step,2);
    assert.equal(source.getFrame(0).atoms[0].id,2);
    assert.deepEqual(source.getFrame(0).atoms[0].position,[3,2,3]);
    assert.equal(source.getFrame(1).cell[0][0],7);
});

test('C19 a standard PDB MODEL without ENDMDL must not count as a completed model',
    auditedGap('1.1.4 counts the unclosed last MODEL as a complete frame'),()=>{
    const good=lines(cryst)+model(1,pdbAtom(1,2));
    const incomplete=good+lines('MODEL        2',pdbAtom(2,3));
    let source;
    try {source=parseStructure(incomplete,'pdb');}
    catch(error) {assert.match(error.message,/ENDMDL|MODEL|未闭合|不完整/);return;}
    assert.equal(source.count,1);
    assert.match(source.warnings.join(' '),/ENDMDL|MODEL|未闭合|不完整/);
});

test('C20 concatenated standalone PDB entries must not silently merge unrelated atoms',
    auditedGap('1.1.4 ignores ordinary PDB END and joins the atoms across entries'),()=>{
    const joined=lines(cryst,pdbAtom(1,2),'END',cryst,pdbAtom(2,3),'END');
    let source;
    try {source=parseStructure(joined,'pdb');}
    catch(error) {assert.match(error.message,/END|多份|拼接/);return;}
    assert.equal(source.count,2);
    assert.equal(source.getFrame(0).atoms.length,1);
    assert.equal(source.getFrame(1).atoms.length,1);
});

test('C21 CP2K mixed-case sections, comments, units and repeated fixed-axis rules agree after manual edit',()=>{
    const motion=['&MOTION','&CONSTRAINT','&FIXED_ATOMS','COMPONENTS_TO_FIX X','LIST 1..2','&END',
        '&FIXED_ATOMS','COMPONENTS_TO_FIX Z','LIST 1','&END','&END CONSTRAINT','&END MOTION'];
    const raw=cp2kCoord(['sCaLeD T','oxygen_site .25 .50 .75 water','H .5 .5 .5 # retained'],{motion});
    const frame=cp2kInitialSource(readCp2kInput(raw)).getFrame(0);
    assert.deepEqual(frame.atoms[0].position,[2,5,9]);
    assert.equal(frame.atoms[0].element,'O');
    assert.equal(frame.atoms[0].label,'oxygen_site');
    assert.deepEqual(frame.atoms.map(atom=>atom.movable),[[false,true,false],[false,true,true]]);
    assert.deepEqual(frame.pbc,[true,true,false]);
});

test('C22 CP2K expands an include referenced by a quoted variable and refuses unresolved control flow',async()=>{
    const files=new Map([['/case/main.inp',cp2kCoord(['@SET PART "atoms.inc"','@INCLUDE "$PART"'])],
        ['/case/atoms.inc','UNIT bohr\nH 2.0D0 0 0\n']]);
    const read=async path=>files.get(path) ?? assert.fail('unplanned include '+path);
    const input=await expandCp2kInput('/case/main.inp',read);
    near(readCp2kInput(input).atoms[0].position[0],1.058354421806);
    files.set('/case/atoms.inc','@INCLUDE "main.inp"');
    await assert.rejects(expandCp2kInput('/case/main.inp',read),/循环/);
    files.set('/case/atoms.inc','@IF 1 == 1\nH 1 0 0\n@ENDIF');
    await assert.rejects(expandCp2kInput('/case/main.inp',read),/@IF/);
    files.set('/case/atoms.inc','H ${UNDEFINED} 0 0');
    await assert.rejects(expandCp2kInput('/case/main.inp',read),/未定义/);
});

test('C23 CP2K explicitly false fractional-coordinate option must keep Cartesian positions',
    auditedGap('1.1.4 treats .FALSE. as scaled coordinates'),()=>{
    const explicit=readCp2kInput(cp2kCoord(['SCALED .FALSE.','UNIT bohr','H 2 0 0']));
    near(explicit.atoms[0].position[0],1.058354421806);
});

test('C24 CP2K input rejects malformed structure and ambiguous systems',()=>{
    assert.throws(()=>readCp2kInput(cp2kCoord(['H 1 2 X'])),/三维坐标/);
    assert.throws(()=>readCp2kInput(cp2kCoord(['H 0 0 0']).replace('&END COORD','&END SUBSYS')),/不一致/);
    assert.throws(()=>readCp2kInput(cp2kCoord(['H 0 0 0'])+cp2kCoord(['O 1 0 0'])),/多个 SUBSYS/);
    assert.throws(()=>cp2kInitialSource(readCp2kInput('&GLOBAL\nPROJECT test\n&END GLOBAL')),/没有内嵌坐标/);
});

test('C25 CP2K changes in trajectory print policy and restart parameters stay separately identifiable',async()=>{
    const log=cp2kLog('MEDIUM','NVT',[[1,.5,-3],[2,1,-2.9]],[
        ' MD| Step number 3',' MD| Time [fs]    1.5',' MD| Potential energy [hartree]    -2.8    -3'
    ])+cp2kLog('LOW','NPT_I',[[1,2,-2.7],[2,4,-2.6]],[' **** PROGRAM ENDED AT 2026-01-01']);
    const data=await parseCp2k(byteReader(log));
    assert.deepEqual(data.runs.map(run=>run.meta.ensemble),['NVT','NPT_I']);
    assert.deepEqual(data.runs.map(run=>run.rows.map(row=>[row.step,row.time,row.potential])),
        [[[1,.5,-3],[2,1,-2.9]],[[1,2,-2.7],[2,4,-2.6]]]);
    assert.equal(data.runs[0].meta.incompleteSummaries,1);
    assert.equal(data.runs[0].meta.outputStride.coordinates,2);
    const schedule=cp2kOutputSchedule(lines('&MOTION','&PRINT','&TRAJECTORY OFF','FILENAME =geometry',
        '&EACH','MD 5','&END EACH','&END TRAJECTORY','&END PRINT','&END MOTION'));
    assert.deepEqual(schedule,[{name:'轨迹',level:'OFF',filename:'=geometry',last:undefined,each:[{kind:'MD',steps:5}]}]);
});

test('C26 CP2K log-only steps and coordinate-only steps remain independent when observations differ',async()=>{
    const log=await parseCp2k(byteReader(cp2kLog('LOW','NVT',[[1,.5,-3],[2,1,-2.9],[3,1.5,-2.8]])));
    const source=lines('1','i = 1, time = 0.5, E = -3.0','H 1 0 0',
        '1','i = 2, time = 1.00, E = -9.9','H 2 0 0','1','i = 4, time = 2, E = -2.7','H 4 0 0');
    const xyz=logSource(await parseCp2k({...byteReader(source),format:'trajectory'}),'coords');
    const {rows}=cp2kView(logSource(log),[xyz],0);
    assert.equal(rows.find(row=>row.step===1).trajectoryIndex,0);
    assert.equal(rows.find(row=>row.step===2).trajectoryRef,undefined);
    assert.equal(rows.find(row=>row.step===3).trajectoryRef,undefined);
    const timeline=cp2kTimeline([{caseName:'same',files:[logSource(log),xyz]}]);
    assert.ok(timeline.notes.some(row=>row.includes('独立保留')));
});

test('C27 CP2K energies retain complete values despite a truncated final record',async()=>{
    const data=await parseCp2k(byteReader(lines(enerHeader,'0 0 0.1 300 -3 -2.9 1',
        '2 1.0 0.2 310 -2.8 -2.6 1')+'4 2.0 0.2 33'));
    assert.equal(data.kind,'ener');
    assert.deepEqual(data.runs[0].rows.map(row=>[row.step,row.temperature,row.potential]),[[0,300,-3],[2,310,-2.8]]);
});

test('C28 a complete CP2K structure using CELL_FILE_NAME must expose the unresolved external cell',
    auditedGap('1.1.4 recognizes the filename but silently omits the external cell'),()=>{
    const input=cp2kCoord(['H 1 2 3'],{cell:['CELL_FILE_NAME "other.cif"','CELL_FILE_FORMAT CIF']});
    const model=readCp2kInput(input);
    assert.equal(model.cell.file,'other.cif');
    const frame=cp2kInitialSource(model).getFrame(0);
    assert.ok(frame.cell || frame.warnings.some(note=>/CELL_FILE_NAME|晶胞文件|external cell/i.test(note)));
});

test('C29 CP2K ANGLES alias must preserve a manually changed non-orthogonal cell',
    auditedGap('1.1.4 defaults the cell to right angles for this documented alias'),()=>{
    const named=readCp2kInput(cp2kCoord(['H 1 2 3'],{cell:['ABC 8 10 12','ALPHA_BETA_GAMMA 80 90 90']}));
    const alias=readCp2kInput(cp2kCoord(['H 1 2 3'],{cell:['ABC 8 10 12','ANGLES 80 90 90']}));
    near(alias.cell.cell[2][1],12*Math.cos(80*Math.PI/180));
    assert.deepEqual(alias.cell.cell,named.cell.cell);
});

test('C30 MSD rejects changed atom identities, cells or non-increasing restart steps before computing a curve',async()=>{
    const {computeMsd}=await import('../web/structure/msd.mjs');
    const settings={start:0,end:1,dt:1,stepsPerFrame:1,coordinates:'mic',timeBasis:'auto',groups:['all'],directions:['total'],elements:[],ids:[]};
    const source=(step,header)=>parseStructure(xdat(4)+xdat(step,header),'xdatcar');
    await assert.rejects(computeMsd(source(5,vaspHeader('2')),settings),/晶胞发生变化/);
    await assert.rejects(computeMsd(source(5,vaspHeader('1','Na Cl')),settings),/元素改变/);
    await assert.rejects(computeMsd(source(1,vaspHeader()),settings),/递增的步号/);
});

test('C31 CP2K PDB linkage and workbench exclude a stopped frame, with duplicate restart steps remaining independent',async()=>{
    const {openCp2kPdbStream}=await import('../web/structure/cp2k-pdb.mjs');
    const cpFrame=(step,time,x,complete=true)=>lines('REMARK    Step '+step+', time = '+time+', E = -3',
        cryst,pdbAtom(1,x),complete ? ['END'] : []);
    const text=cpFrame(4,2,1)+cpFrame(0,0,2)+cpFrame(1,.5,3,false);
    const trajectory=await parseCp2k({...byteReader(text),format:'trajectory'});
    const workbench=await openCp2kPdbStream(byteReader(text));
    assert.deepEqual(trajectory.runs.map(run=>run.rows.map(row=>row.step)),[[4],[0]]);
    assert.equal(workbench.count,2);
    assert.deepEqual((await workbench.getFrame(1)).atoms[0].position,[2,2,3]);
});

test('C32 CP2K energy histories retain independent segments after repeated headers and time reset',async()=>{
    const data=await parseCp2k(byteReader(lines(enerHeader,'0 0 .1 300 -3 -2.9 1','4 2 .2 310 -2.8 -2.6 1',
        enerHeader,'0 0 .1 320 -4 -3.9 1','1 .25 .2 330 -3.8 -3.6 1')));
    assert.deepEqual(data.runs.map(run=>run.rows.map(r=>[r.step,r.time,r.temperature])),
        [[[0,0,300],[4,2,310]],[[0,0,320],[1,.25,330]]]);
});

test('C33 CP2K energy history must report a malformed completed interior row instead of quietly dropping it',
    auditedGap('1.1.4 silently drops an interior row containing an overflow field'),async()=>{
    const text=lines(enerHeader,'0 0 .1 300 -3 -2.9 1','1 .5 .2 **** -2.9 -2.7 1','2 1 .2 315 -2.8 -2.6 1');
    let data;
    try {data=await parseCp2k(byteReader(text));}
    catch(error) {assert.match(error.message,/invalid|malformed|column|溢出|数值|格式|列/i);return;}
    const missingField=data.runs[0].rows.find(row=>row.step===1);
    if (missingField) {
        assert.equal(missingField.temperature,undefined);
        near(missingField.potential,-2.9);
        return;
    }
    const notes=[...(data.warnings ?? []),...(data.runs[0].warnings ?? [])];
    assert.ok(notes.some(note=>/step 1|line 3|invalid|malformed|第 ?3 行|溢出|数值/i.test(note)),
        'step 1 disappeared without a diagnostic');
});

test('C34 a LAMMPS dump missing IDs and boundary flags can be viewed but cannot silently feed MSD',async()=>{
    const {computeMsd}=await import('../web/structure/msd.mjs');
    const text=[0,1].map(n=>dumpFrame(n,['','0 8','0 8','0 8'],'element x y z',['H '+n+' 0 0'])).join('');
    const data=parseStructure(text,'lammps-dump');
    assert.equal(data.count,2);
    assert.match(data.warnings.join(' '),/no atom IDs/i);
    assert.match(data.warnings.join(' '),/no boundary flags/i);
    const settings={start:0,end:1,dt:1,stepsPerFrame:1,coordinates:'mic',timeBasis:'auto',groups:['all'],directions:['total'],elements:[],ids:[]};
    await assert.rejects(computeMsd(data,settings),/显式原子 ID/);
    await assert.rejects(computeMsd(data,{...settings,assumeOrder:true}),/确认周期边界/);
});

test('C35 real VASP OUTCAR concatenation retains job versions and properties without sharing indices',{
    skip:!process.env.RDT_VASP_PUBLIC_FIXTURES
},async()=>{
    const {parseOutcar}=await import('../web/structure/vasp-output.mjs');
    const {readFile}=await import('node:fs/promises');
    const {join}=await import('node:path');
    const base=join(process.env.RDT_VASP_PUBLIC_FIXTURES,'dpdata','tests','poscars');
    const fixtures=await Promise.all(['OUTCAR.h2o.md.10','OUTCAR.Ge.vdw'].map(file=>readFile(join(base,file),'utf8')));
    const one=await parseOutcar(byteReader(fixtures[0]));
    const two=await parseOutcar(byteReader(fixtures[1]));
    const joined=await parseOutcar(byteReader(fixtures.join('\n')));
    assert.deepEqual(joined.runs.map(r=>[r.version,r.kind,r.count]),
        [...one.runs,...two.runs].map(r=>[r.version,r.kind,r.count]));
    assert.deepEqual(joined.records.map(r=>[r.run,r.step,r.data.toten,r.data.temperature]),
        [...one.records.map(r=>[r.run,r.step,r.data.toten,r.data.temperature]),
         ...two.records.map(r=>[one.runs.length+r.run,r.step,r.data.toten,r.data.temperature])]);
});

test('C36 real CP2K 9.1 NVT and NPT logs stay separate when joined across print and ensemble differences',{
    skip:!process.env.RDT_CP2K_SAMPLES
},async()=>{
    const {readFile}=await import('node:fs/promises');
    const {join}=await import('node:path');
    const base=process.env.RDT_CP2K_SAMPLES;
    const logs=await Promise.all(['nvt','npt'].map(dir=>readFile(join(base,dir,'simulation-report'),'utf8')));
    const standalone=await Promise.all(logs.map(log=>parseCp2k(byteReader(log))));
    const joined=await parseCp2k(byteReader(logs.join('\n')));
    const summarize=run=>[run.meta.version,run.meta.ensemble,run.rows.map(r=>[r.step,r.time,r.temperature,r.potential,r.volume])];
    assert.deepEqual(joined.runs.map(summarize),standalone.flatMap(log=>log.runs).map(summarize));
    assert.equal(joined.runs.length,2);
    assert.match(joined.runs[0].meta.ensemble,/NVT/);
    assert.match(joined.runs[1].meta.ensemble,/NPT/);
    assert.ok(joined.runs.every(run=>run.rows.length>0));
});
