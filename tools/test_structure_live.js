// Renderer smoke: node tools/test_structure_live.js <local Chromium executable> (Node 22+).
// Also accepts RDT_CHROMIUM. Uses only a loopback mock, synthetic files, and a temporary browser profile.
// Set RDT_CP2K_ONLY=1 to exercise only the CP2K workflow.
// Set RDT_COORDINATION_ONLY=1 for the periodic neighborhood and polyhedron checks.
// Set RDT_CP2K_LINKED_XYZ_ONLY=1 for linked XYZ inputs, same-server comparison and trajectory frames.
// Set RDT_WB07_INPUT_ONLY=1 for bilingual search, fixes and snapshot comparisons in all three editors.
// Set one RDT_WB10_{CP2K,CP2K_B,VASP,LAMMPS,REPORT,CATALOG,RECIPE,MULTIWFN}_ONLY=1 for a focused WB10 local renderer suite.
// Set one RDT_WB12_{HOME,CATALOG}_ONLY=1 for WB12 workspace navigation using the same isolated local fixture.
// Set RDT_WB07_ROUTES_ONLY=1 to stop after the search and route checks.
// Set RDT_CALCULATION_ENTRY_ONLY=1 for the public three-engine Workbench entry and local ZIP fixture.
// Set RDT_OUTPUT_CHECK_ONLY=lammps|vasp|vasp-md|cp2k for one synthetic output review workflow.
// Set RDT_LAMMPS_ONLY=1 to verify log import, data export and trajectory matching.
// Set RDT_RELEASE_ABOUT_ONLY=1 to verify one-click updates with a mock native bridge.
// Set RDT_RESPONSIVE_ONLY=1 to verify the desktop pages and scientific views at multiple viewport sizes and scales.
// Set RDT_DOPING_ONLY=1 to verify the doping editor and capture its guide images.
// Set RDT_SURFACE_ONLY=1 to verify slab modeling and capture its guide images.
// Set RDT_DEPTH_ONLY=1 to verify optical blur and capture its guide images.
// Set RDT_RENAME_ONLY=1 to verify remote rename and capture its guide images.
// Set RDT_PHASE3_ONLY=1 for case summaries, publication plots, working-copy changes and scheduler progress.
// Set RDT_DOC_SCREENSHOTS to a writable directory to capture screenshots of the synthetic fixture.
// RDT_CHROMIUM_PROFILE_PARENT sets a scratch directory. RDT_CHROMIUM_NO_SANDBOX=1 is an opt-in
// for running these trusted assets without Chromium sandboxing when the sandbox is unavailable.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const web = path.resolve(__dirname, '../web');
const fixtureVersion=process.env.RDT_DOC_SCREENSHOTS ? require('node:fs').readFileSync(path.resolve(__dirname,'../VERSION'),'utf8').trim() : '91.2.3';
const spectralInputs=process.env.RDT_FLOWS_ONLY==='spectra'?Object.keys(require('./spectra-fixtures.cjs').files).map(n=>'/fixture/'+n):[];
const outputRoute = process.env.RDT_OUTPUT_CHECK_ONLY;
const outputChecks = new Map([
    ['lammps', './lammps-pressure-live.cjs'],
    ['vasp', './vasp-dos-grid-live.cjs'],
    ['vasp-md', './vasp-md-events-live.cjs'],
    ['cp2k', './cp2k-velocity-live.cjs']
]);
if (outputRoute) assert.ok(outputChecks.has(outputRoute), 'Unknown RDT_OUTPUT_CHECK_ONLY: ' + outputRoute);
const outputCheck = outputRoute ? require(outputChecks.get(outputRoute)) : null;
const outputPaths = outputCheck ? Object.keys(outputCheck.files) : [];
const sid = 'structure-fixture';
const root = '/fixture';
const source = `${root}/XDATCAR`;
const previewRace = root+'/reader-race.log', lockedPreview = root+'/password-reader.log';
const logHead = 'Start of the synthetic log · 晶';
const logTail = '\nTail of the synthetic log. Searchable status. 计算完成 🧪\n';
const logHeadBytes = Buffer.byteLength(logHead);
const logPageCut = logHeadBytes-2;
const xdatcar = [
    'Synthetic three-frame XDATCAR', '1.0', '8 0 0', '0 8 0', '0 0 8', 'Si O', '1 1',
    'Direct configuration= 4',  '0.125 0.25 0.375', '0.625 0.5 0.375',
    'Direct configuration= 17', '0.375 0.5 0.25',   '0.625 0.5 0.375',
    'Direct configuration= 29', '0.75 0.375 0.125', '0.625 0.5 0.375', ''
].join('\n');
const outcarPath=root+'/OUTCAR',oszicarPath=root+'/OSZICAR',altOutcar=root+'/OUTCAR.alt',linkPath=root+'/XDATCAR.link';
const refFolder=root+'/reference',refOutcar=refFolder+'/OUTCAR';
const electronicFixture=require('./electronic_fixture.js');
const scfFolder=root+'/scf',scfSource=scfFolder+'/OUTCAR';
const electronicFiles=Object.fromEntries(Object.entries({
    EIGENVAL:electronicFixture.eigenval,DOSCAR:electronicFixture.dos,PROCAR:electronicFixture.procar,
    POSCAR:electronicFixture.poscar,INCAR:electronicFixture.incar,KPOINTS:electronicFixture.kpoints,
    'scf/OUTCAR':electronicFixture.outcar,'scf/DOSCAR':electronicFixture.dos,
    'scf/POSCAR':electronicFixture.slabPoscar.replace('Si O\n1 1','O Si\n1 1'),
    'scf/LOCPOT':electronicFixture.locpot.replace('Si O\n1 1','O Si\n1 1'),
    'EIGENVAL.peer':electronicFixture.eigenval,'KPOINTS.peer':electronicFixture.kpoints,
    'EIGENVAL.broken':'incomplete\n',
    'POSCAR.peer':electronicFixture.poscar,'INCAR.peer':electronicFixture.incar,
    'OUTCAR.scan':electronicFixture.staticRun(600,-10),'scf/OUTCAR.scan':electronicFixture.staticRun(450,-9.94),
    'POSCAR.scan':electronicFixture.poscar,'scf/POSCAR.scan':electronicFixture.poscar,
    'KPOINTS.scan':'baseline\n0\nGamma\n6 6 1\n0 0 0\n','scf/KPOINTS.scan':'trial\n0\nGamma\n4 4 1\n0 0 0\n',
    'scf/INCAR':electronicFixture.incar+'ICHARG = 2\n','scf/KPOINTS':'SCF grid\n0\nGamma\n5 5 5\n0 0 0\n'
}).map(([name,value])=>[root+'/'+name,value]));
const outcarStep = (n,hasForces,temperature) => [
    '--- Iteration '+n+'( 1) ---', ' free energy TOTEN = -'+(40+n-.4)+' eV',
    '--- Iteration '+n+'( 2) ---', ' free energy TOTEN = -'+(40+n)+' eV',
    '--- aborting loop because EDIFF is reached ---',
    ' external pressure = 6.00 kB', ' in kB 6 6 6 0 0 0',
    ...(hasForces ? [' direct lattice vectors        reciprocal lattice vectors',
        ' 8 0 0 .125 0 0',' 0 8 0 0 .125 0',' 0 0 8 0 0 .125',
        ' POSITION TOTAL-FORCE (eV/Angst)',' ---'.padEnd(8,'-'),
        ' 0 0 0  1.0 2.0 2.0',' 1 1 1  4.0 0.0 0.0',' ------'] : []),
    ' FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
    ' free  energy TOTEN = -'+(40+n)+' eV',
    ' energy without entropy = -'+(40+n)+' energy(sigma->0) = -'+(40+n),
    ' ENERGY OF THE ELECTRON-ION-THERMOSTAT SYSTEM (eV)',
    ' kinetic energy EKIN = 0.2',
    ...(temperature ? [' kin. lattice EKIN_LAT=0.0 (temperature '+temperature+' K)'] : []),
    ' total energy ETOTAL = -'+(40+n-.2)+' eV',' LOOP+: cpu time 1'
].join('\n')+'\n';
const testOutcar = 'vasp.5.4.4.18Apr17\n NIONS = 2 IBRION = 0 NSW = 4\n POTIM = 2.5 NELM = 4 ISIF = 2 NBLOCK = 2\n' +
    ' VRHFIN =Si: s2p2\n VRHFIN =O: s2p4\n ions per type = 1 1\n'+
    outcarStep(1,true,280)+outcarStep(2,false,0)+(' '.repeat(2046)+'\n').repeat(1070)+outcarStep(4,true,320);
const linkedXdatcar=['Linked trajectory','1','8 0 0','0 8 0','0 0 8','Si O','1 1','Direct configuration= 2',
    '0 0 0','.125 .125 .125','Direct configuration= 4','.25 .25 .25','.125 .125 .125',''].join('\n');
const testOszicar = '   1 T= 280 E= -40.8 F= -41 E0= -41 EK= .2\n   2 T= 300 E= -41.8 F= -42 E0= -42 EK= .2\n';
const largePath = `${root}/XDATCAR.large`;
const largeTrajectory = xdatcar.replace('Direct configuration= 29', (' '.repeat(1023) + '\n').repeat(1100) + 'Direct configuration= 29');
const crowdedPath = `${root}/crowded.extxyz`;
const crowded = ['3200','Lattice="60 0 0 0 60 0 0 0 24" pbc="T T F" Properties=species:S:1:pos:R:3',
    ...Array.from({length:3200}, (_,i) => `C ${3*(i%20)} ${3*(Math.floor(i/20)%20)} ${3*Math.floor(i/400)}`),''].join('\n');
const outsidePath = `${root}/outside.extxyz`;
const outside = [
    '2','Lattice="4 0 0 0 4 0 0 0 4" Origin="1 2 3" pbc="T T T" Properties=species:S:1:pos:R:3:move_mask:L:3',
    'Si 10.5 2.5 3.5 F F F','O 3.5 2.5 3.5 T T T',''
].join('\n');
const lammpsPath = `${root}/sample.data`;
const dopingPath = `${root}/doping.vasp`;
const lammpsLog = root+(process.env.RDT_RELIABILITY_ONLY==='1' ? '/log.lammps' : '/production.stdout');
const lammpsDump = root+'/dump.production', renamedDump=root+'/dump.renamed', lammpsNoTime=root+'/dump.without-time';
const lammpsTranscript = [
    'LAMMPS (22 Jul 2025)', 'units metal', 'dimension 3', 'thermo_style custom step time temp pe press', 'run 300',
    'Step Time Temp PotEng Press', '0 0 298.3 -13.1 2.1', '100 .12345679 303.1 -12.9 1.8',
    'WARNING: synthetic diagnostic', '200 .22 301.6 -12.8 2.4', '300 .35 297.9 -12.7 2.2',
    'Loop time of 0.1 on 1 procs for 300 steps with 2 atoms',
    'reset_timestep 0 time 0.35', 'thermo_modify colname step Cycle', 'run 100',
    'Cycle Time Temp PotEng Press', '0 .35 298.2 -12.7 2.2', '100 .45 300 -12.8 2.0', '200 .55 30'
].join('\n');
const lammpsSnapshots = [[0,0],[100,.123456789023],[0,.35],[100,.45]].map(([step,time],i)=>[
    ...(i===0 ? ['ITEM: UNITS','metal'] : []),'ITEM: TIME',time,'ITEM: TIMESTEP',step,'ITEM: NUMBER OF ATOMS',2,
    'ITEM: BOX BOUNDS pp pp pp','0 8','0 8','0 8','ITEM: ATOMS id type element x y z vx vy vz q fx fy fz mol c_load[1]',
    '1 1 Si '+(2+i)+' 2 2 1 0 0 -0.25 0.1 0 0 3 '+(-.8+.6*i),'2 2 O 4 4 4 0 1 0 0.25 -0.1 0 0 3 '+(.9-1.1*i),''
].join('\n')).join('')+'ITEM: TIME\n.5\nITEM: TIMESTEP\n200\nITEM: NU';
const slabPath = `${root}/tilted.extxyz`;
const cifPath = `${root}/inversion.cif`;
const perovskitePath = `${root}/SrTiO3.vasp`;
const perovskite = [
    'Cubic SrTiO3', '1.0', '4 0 0', '0 4 0', '0 0 4', 'Sr Ti O', '1 1 3',
    'Direct', '0 0 0', '0.5 0.5 0.5', '0.5 0.5 0', '0.5 0 0.5', '0 0.5 0.5', ''
].join('\n');
const symmetryCif = [
    'data_inversion', '_cell_length_a 5', '_cell_length_b 5', '_cell_length_c 5',
    '_cell_angle_alpha 90', '_cell_angle_beta 90', '_cell_angle_gamma 90',
    "_space_group_name_H-M_alt 'P -1'", 'loop_', '_space_group_symop_id', '_space_group_symop_operation_xyz',
    "identity 'x,y,z'", "invert '-x,-y,-z'",
    'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y',
    '_atom_site_fract_z', 'Si1 Si 0 0 0', 'O1 O 0.125 0.25 0.375', ''
].join('\n');
const slab = [
    '2',
    'Lattice="4 0 0 1 5 0 0 0 20" Origin="1 2 3" pbc="T T F" Properties=species:S:1:pos:R:3:id:I:1:move_mask:L:3',
    'Si 1.5 2.5 4 5 F F F',
    'O 2 3 5 9 T T T',
    ''
].join('\n');
const lammpsData = [
    'Synthetic data without units, boundaries or element names', '',
    '2 atoms', '2 atom types', '', '0 2 xlo xhi', '0 2 ylo yhi', '0 2 zlo zhi', '',
    'Atoms # atomic', '', '1 1 0.1 0.2 0.3', '2 2 0.5 0.6 0.7', ''
].join('\n');
const noCellPath=root+'/properties.xyz',pdbRoundtrip=root+'/roundtrip.pdb';
const recoveryOrdinalPath=root+'/recovery-ordinal.XDATCAR',pickPath=root+'/pick-regression.extxyz',overlapPath=root+'/overlap.extxyz';
const flaggedPath=root+'/wrapped-flags.data',crossingPath=root+'/crossing-endpoint.extxyz';
const noCell='3\nProperties=species:S:1:pos:R:3:forces:R:3:magmom:R:1 force_units="eV/Å" moment_units="μB"\n'+
    'Si 1 1 1 3 4 0 -2\nO 5 1 1 0 0 1 .4\nO 1 2 1 0 2 0 .7\n';
const cp2kLog=root+'/custom-run-note',cp2kEner=root+'/thermodynamics',cp2kCoords=root+'/raw-coordinates';
const cp2kInput=root+'/linked.inp';
const cp2kTail=root+'/tail-coordinates.xyz',cp2kPdos=root+'/survey-k1.pdos',cp2kNeb=root+'/band-note';
const cp2kRestart=root+'/survey-1.restart',cp2kScan=root+'/scan.json';
const cp2kCube=root+'/field.cube',cp2kMolden=root+'/demo-vibrations.mol',cp2kBand=root+'/chain.bs';
const cp2kCv=root+'/demo-COLVAR-1.metadynLog',cp2kCv2=root+'/demo-COLVAR-2.metadynLog',cp2kHills=root+'/demo-HILLS-1.metadynLog';
const cp2kReplica=root+'/demo-Replica_nr_1.xyz',eventTrajectory=root+'/event-trace.extxyz';
const cp2kPdbLog=root+'/pdb-simulation.log',cp2kPdb=root+'/pdb-test-pos-1.pdb';
const cp2kXyzLog=root+'/xyz-simulation.log',cp2kXyz=root+'/xyz-test-pos-1.xyz';
const cp2kXyzInputLog=root+'/xyz-input-cell.log',cp2kXyzInput=root+'/xyz-cell.inp';
const cp2kCellInput=ensemble=>['&GLOBAL',' RUN_TYPE MD','&END GLOBAL','&FORCE_EVAL',' &SUBSYS','  &CELL',
    '   ABC 7 8 9','  &END CELL',' &END SUBSYS','&END FORCE_EVAL','&MOTION',' &MD',
    '  ENSEMBLE '+ensemble,' &END MD','&END MOTION',''].join('\n');
const cp2kPdbFrame=(step,time,energy,x)=>[
    `REMARK    Step ${step}, time = ${time}, E = ${energy}`,
    'CRYST1    7.000    8.000    9.000  90.00  90.00  90.00',
    'ATOM      1 H                 '+x.toFixed(3).padStart(8)+'   2.500   2.500  0.00  0.00           H',
    'END',''
].join('\n');
const hbondTrajectory=root+'/hydrogen-trace.extxyz';
const interactionCube='Multiwfn\nGrid fixture\n3 0 0 0\n-2 4 0 0\n-2 0 2 0\n-2 0 0 2\n8 8 0 0 0\n1 1 1 0 0\n8 8 2.9 0 0\n';
const scanCases=[1,2].map((cutoff,i)=>({id:'case-00'+(i+1),project:'scan-case-00'+(i+1),
    cutoff:cutoff*100,relativeCutoff:50,kpoints:[1,1,1],epsScf:1e-6,output:'case-00'+(i+1)+'/cp2k.out'}));
const cp2kFiles={
    [root+'/silicon.inp']:[
        '&GLOBAL',' PROJECT silicon',' RUN_TYPE CELL_OPT','&END GLOBAL',
        '&FORCE_EVAL',' METHOD QS',' &DFT','  BASIS_SET_FILE_NAME BASIS_MOLOPT','  POTENTIAL_FILE_NAME GTH_POTENTIALS',
        '  &MGRID','   CUTOFF [Ha] 300','   REL_CUTOFF [Ry] 60','  &END MGRID',' &END DFT',' &SUBSYS',
        '  &CELL','   ABC 5.43 5.43 5.43','  &END CELL','  &COORD','   SCALED TRUE',
        '   Si 0 0 0','   Si 0 .5 .5','   Si .5 0 .5','   Si .5 .5 0',
        '   Si .25 .25 .25','   Si .25 .75 .75','   Si .75 .25 .75','   Si .75 .75 .25','  &END COORD',
        '  &KIND Si','   ELEMENT Si','   BASIS_SET DZVP-MOLOPT-GTH-q4','   POTENTIAL GTH-PBE-q4',
        '   POTENTIAL_FILE_NAME data/Si_POTENTIALS','  &END KIND',' &END SUBSYS','&END FORCE_EVAL',
        '&MOTION',' &CELL_OPT','  EXTERNAL_PRESSURE [GPa] 5','  PRESSURE_TOLERANCE [bar] 50',
        '  CONSTRAINT XY','  KEEP_ANGLES TRUE','  MAX_FORCE 1D-5',' &END CELL_OPT','&END MOTION',''
    ].join('\n'),
    [cp2kCube]:'Quickstep\nSpin density\n1 0 0 0\n2 1 0 0\n2 0 1 0\n2 0 0 1\n1 0 1 1 1\n'+
        '-0.10000E+001-0.10000E+001\n'.repeat(2)+' 0.10000E+001 0.10000E+001\n'.repeat(2),
    [cp2kMolden]:'[Molden Format]\n[FREQ]\n-24.5\n[FR-COORD]\nH 0 0 0\n[FR-NORM-COORD]\nvibration 1\n0.5 0 0\n',
    [cp2kBand]:'# Set 1: 2 special points, 2 k-points, 2 bands\n# Special point 1 0 0 0 GAMMA\n# Special point 2 .5 0 0 X\n'+
        '# Point 1 Spin 1: 0 0 0 .5\n1 -6 2\n2 2 0\n# Point 2 Spin 1: .5 0 0 .5\n1 -7 2\n2 1 0\n',
    [cp2kCv]:'0.5 2 3 0 0 0 0 0 0\n',
    [cp2kCv2]:'1.0 2.1 4 0 0 0 0 0 0\n',
    [cp2kHills]:'0.5 2 0.1 .002\n1.0 2.1 0.1 .0015\n',
    [cp2kReplica]:'2\ni = 2, time = 0, E = -3.0\nH 1 1 1\nH 1.75 1 1\n',
    [eventTrajectory]:[.8,.8,2.2,2.3].map((x,i)=>'2\nProperties=species:S:1:pos:R:3:id:I:1 pbc="F F F" step='+i+'\nH 0 0 0 1\nO '+x+' 0 0 2\n').join(''),
    [cp2kPdb]:cp2kPdbFrame(1,'.500',-3,1)+cp2kPdbFrame(3,'1.500',-2.8,3),
    [cp2kXyz]:'1\ni = 1, time = .500, E = -3\nH 1 2 3\n1\ni = 2, time = 1, E = -2.9\nH 2 2 3\n',
    [cp2kXyzLog]:[' **** PROGRAM STARTED AT 2026-01-01',' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type MD',
        ' GLOBAL| Project name xyz-test',' MD_PAR| Ensemble type NVT',' MD_PAR| Coordinates 1 xyz-test-pos-1.xyz',' CELL| Volume [angstrom^3]: 504',
        ' CELL| Vector a [angstrom]: 7 0 0 |a| = 7',' CELL| Vector b [angstrom]: 0 8 0 |b| = 8',
        ' CELL| Vector c [angstrom]: 0 0 9 |c| = 9',
        ...[-3,-2.9].flatMap((energy,i)=>[' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: '+energy,
            ' MD| Step number    '+(i+1),' MD| Time [fs]    '+(.5*(i+1)),
            ' MD| Potential energy [hartree]    '+energy+'   -3',' MD| *******']),
        ' **** PROGRAM ENDED AT 2026-01-01',''].join('\n'),
    [cp2kPdbLog]:[' **** PROGRAM STARTED AT 2026-01-01',' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type MD',
        ' GLOBAL| Project name pdb-test',' MD_PAR| Coordinates 1 pdb-test-pos-1.xyz',
        ...[-3,-2.9,-2.8].flatMap((energy,i)=>[' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: '+energy,
            ' MD| Step number    '+(i+1),' MD| Time [fs]    '+(.5*(i+1)),
            ' MD| Potential energy [hartree]    '+energy+'   -3',' MD| *******']),
        ' **** PROGRAM ENDED AT 2026-01-01',''].join('\n'),
    [hbondTrajectory]:[2.9,4.8].map((x,i)=>'3\nProperties=species:S:1:pos:R:3:id:I:1 pbc="F F F" step='+i+'\nO 0 0 0 10\nH 1 0 0 20\nO '+x+' 0 0 30\n').join(''),
    [root+'/charges.chg']:'O 0 0 0 -.25\nH 1 0 0 .30\nO 2.9 0 0 -.05\n',
    [root+'/reordered.pqr']:'REMARK Generated by Multiwfn\nHETATM 1 O MOL A 1 2.9 0 0 -.05 1.5\n'+
        'HETATM 2 O MOL A 1 0 0 0 -.25 1.5\nHETATM 3 H MOL A 1 1 0 0 .30 1.2\n',
    [root+'/CPprop.txt']:'--- CP 1, Type (3,-3) ---\nCorresponding nucleus: 1(O)\nPosition (Angstrom): 0 0 0\n'+
        '--- CP 2, Type (3,-3) ---\nCorresponding nucleus: 2(H)\nPosition (Angstrom): 1 0 0\n'+
        '--- CP 3, Type (3,-3) ---\nCorresponding nucleus: 3(O)\nPosition (Angstrom): 2.9 0 0\n'+
        '--- CP 4, Type (3,-1) ---\nConnected atoms: 2(H) -- 3(O)\nPosition (Angstrom): 1.85 0 0\nDensity of all electrons: .02\n',
    [root+'/bndmat.txt']:'***** Bond order matrix *****\n1 2 3\n1 0.0 .8 .0\n2 .8 .0 -.25\n3 .0 -.25 .0\n',
    [root+'/ridge.cub']:interactionCube+'0 0 0 0 1 1 1 1\n',
    [root+'/sign.cub']:interactionCube+'-.04 -.04 -.04 -.04 .02 .02 .02 .02\n',
    [root+'/func2.cub']:interactionCube+'0 0 0 0 1 1 1 1\n',
    [root+'/func1.cub']:interactionCube+'-.04 -.04 -.04 -.04 .02 .02 .02 .02\n',
    [cp2kTail]:'1\ni = 1, time = 0.500, E = -3.0\nH 0 0 0\n1\ni = 3, time = 1.500, E = -2.8\nH 2 0 0\n',
    [cp2kPdos]:'# Projected DOS for atomic kind H at iteration step i = 0, E(Fermi) = -0.2 a.u.\n'+
        '# MO Eigenvalue [a.u.] Occupation s px\n1 -0.2 2 1 0\n2 0.1 0 0.1 0.9\n',
    [cp2kNeb]:[' **** PROGRAM STARTED AT 2026-01-01',' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type BAND',
        ' BAND TYPE = CI-NEB',' STEP NUMBER = 2',' NUMBER OF NEB REPLICA = 3',' DISTANCES REP = 0.3 0.4',
        ' ENERGIES [au] = -3 -2.8 -2.9',' ********************************',' **** PROGRAM ENDED AT 2026-01-01',''].join('\n'),
    [cp2kRestart]:'&GLOBAL\n PROJECT survey\n RUN_TYPE MD\n&END GLOBAL\n&FORCE_EVAL\n &SUBSYS\n  &CELL\n  ABC 6 7 8\n  &END CELL\n  &COORD\n   H 0 0 0\n   H 1 0 0\n  &END COORD\n  &VELOCITY\n   0 0 0\n   0 0 0\n  &END VELOCITY\n &END SUBSYS\n&END FORCE_EVAL\n&MOTION\n &MD\n  ENSEMBLE NVE\n  STEP_START_VAL 4\n  TIME_START_VAL 2\n &END MD\n&END MOTION\n',
    [cp2kScan]: JSON.stringify({format:'RemoteDrive-Term CP2K scan v1',cases:scanCases}),
    ...Object.fromEntries(scanCases.map((row,index)=>[root+'/'+row.output,[
        ' **** PROGRAM STARTED AT 2026-01-01',' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type ENERGY_FORCE',
        ' GLOBAL| Project name '+row.project,' *** SCF run converged in 4 steps',
        ' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: '+(-3+index*.01),
        ' ATOMIC FORCES in [a.u.]',' 1 1 H '+(.3+index*.01)+' 0 -0.4',' SUM OF ATOMIC FORCES 0.3 0 -0.4 0.5',
        ' CP2K                                 1  1.0    0.050    0.050    0.694    0.694',' **** PROGRAM ENDED AT 2026-01-01',''
    ].join('\n')])),
    [cp2kInput]:['&GLOBAL',' RUN_TYPE MD','&END GLOBAL','&FORCE_EVAL',' &SUBSYS','  &CELL','   ABC 6 7 8',
        '   ALPHA_BETA_GAMMA 90 90 75','  &END CELL','  &TOPOLOGY','   COORD_FILE_FORMAT XYZ',
        '   COORD_FILE_NAME raw-coordinates','  &END TOPOLOGY',' &END SUBSYS','&END FORCE_EVAL','&MOTION',' &CONSTRAINT',
        '  &FIXED_ATOMS','    COMPONENTS_TO_FIX XZ','    LIST 1','  &END FIXED_ATOMS',' &END CONSTRAINT',
        ' &PRINT','  &TRAJECTORY','   &EACH','    MD 1','   &END EACH','   ADD_LAST NUMERIC','  &END TRAJECTORY',' &END PRINT','&END MOTION',''].join('\n'),
    [cp2kLog]:[
        ' **** PROGRAM STARTED AT 2026-01-01',' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type MD',
        ' GLOBAL| Project name survey',' MD_PAR| Ensemble type NVE',' MD_PAR| Energies     1    thermodynamics',
        ' MD_PAR| Coordinates  1    raw-coordinates',' SCF WAVEFUNCTION OPTIMIZATION',
        ' Step     Update method      Time    Convergence         Total energy    Change',
        ' -------------------------------------------',' 1 NoMix/Diag. 0.15E+00  0.1  1e-7  -3  -1e-4',
        ' *** SCF run converged in 1 steps ***',' Mulliken Population Analysis',
        ' # Atom Element Kind Net charge Spin moment',' 1 H 1 0 0.2',' 2 H 1 0 0.5',' # Total charge and spin 0 0.7',
        ' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -3',
        ' ATOMIC FORCES in [a.u.]',' # Atom Kind Element X Y Z',' 1 1 H 0.3 0 -0.4',' SUM OF ATOMIC FORCES 0.3 0 -0.4 0.5',
        ' MD| Step number    1',' MD| Time [fs]    0.5',' MD| Potential energy [hartree]    -3   -3',' MD| *******',
        ' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -2.9',
        ' MD| Step number    2',' MD| Time [fs]    1',' MD| Potential energy [hartree]    -2.9   -2.95',' MD| *******',
        ' **** PROGRAM ENDED AT 2026-01-01',''
    ].join('\n'),
    [cp2kEner]:'# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n1 .5 .25 303 -3 -2.71 1\n2 1 .24 305 -2.9 -2.63 1\n',
    [cp2kCoords]:'1\ni = 1, time = 0.500, E = -3.0\nH 0 0 0\n1\ni = 2, time = 1.000, E = -2.9\nH 1 0 0\n'
};
cp2kFiles[cp2kXyzInputLog]=cp2kFiles[cp2kXyzLog].replace(/^ CELL\|[^\n]*\n/gm,'');
cp2kFiles[cp2kXyzInput]='&GLOBAL\n RUN_TYPE MD\n&END GLOBAL\n';
const localName = 'XDATCAR-derived.vasp';
const remoteName = 'middle-edited.vasp';

async function until(label, test, ms = 10000) {
    const deadline = Date.now() + ms;
    for (;;) {
        const result = await test();
        if (result) return result;
        if (Date.now() >= deadline) throw Error('Timed out: ' + label);
        await delay(40);
    }
}

let localExercise;
function fixture() {
    const files = new Map([[source, xdatcar], [lammpsPath, lammpsData], [slabPath, slab],
        [cifPath, symmetryCif], [perovskitePath, perovskite], [largePath,largeTrajectory],[crowdedPath,crowded],[outsidePath,outside]]);
    for (const name of outputPaths) {
        assert.equal(path.posix.dirname(name),root,'output fixtures must be in /fixture');
        assert.equal(typeof outputCheck.files[name],'string');
        assert.ok(!files.has(name),'do not replace a standard fixture: '+name);
        files.set(name,outputCheck.files[name]);
    }
    const transfer = { downloadHistory: [], uploadHistory: [] };
    const state = { appVersion:fixtureVersion,servers: [{ id: sid, name: 'Structure fixture', host:'demo.example.invalid', port:22, user: 'fixture', start: root, mode: 'key' }],
        recent: [], favorites: [], watched: [], templates: [], ...transfer };
    const unexpected = [], calls = [], sse = new Set(), assets = new Set();
    let holdRead, holdTail, holdRpc, largeStats = 0, interruption = true, capacityUsed = 2;
    const reply = (res, type, body, status = 200) => {
        res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        res.end(body);
    };
    const server = http.createServer(async (req, res) => {
        try {
            const { pathname } = new URL(req.url, 'http://127.0.0.1');
            if (localExercise && req.method==='POST' && pathname==='/fixture-local') {
                const chunks=[];
                for await (const chunk of req) chunks.push(chunk);
                let value;
                try {value=await localExercise(...JSON.parse(Buffer.concat(chunks).toString()));}
                catch (error) {value={error:error.message};}
                if (value.bytes) value.bytes=Buffer.from(value.bytes).toString('base64');
                return reply(res,'application/json',JSON.stringify(value));
            }
            if (req.method === 'GET' && pathname === '/events') {
                res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
                res.write(': ready\n\n');
                sse.add(res);
                res.on('close', () => sse.delete(res));
                return;
            }
            if (req.method === 'POST' && pathname === '/rpc') {
                const chunks = [];
                for await (const chunk of req) chunks.push(chunk);
                const { action, json } = JSON.parse(Buffer.concat(chunks).toString());
                const args = JSON.parse(json || '{}');
                calls.push({ action, args });
                if (args.server !== undefined) assert.equal(args.server, sid);
                if (holdRpc && action===holdRpc.action && args.path===holdRpc.path && !holdRpc.entered) {
                    holdRpc.entered=true;
                    await holdRpc.promise;
                }
                let value;
                switch (action) {
                    case 'state': value = state; break;
                    case 'disconnect': capacityUsed=3;value=state;break;
                    case 'prewarm': value = {}; break;
                    case 'favoriteStatus': value = { items: [] }; break;
                    case 'pollWatches': value = {watched: state.watched || []}; break;
                    case 'transferSnapshot': value = transfer.snapshotQueue?.shift() ?? { live: [] }; break;
                    case 'transferHistorySnapshot': value = transfer; break;
                    case 'ptyOpen': value = {seq:1,data:'fixture@demo:~/fixture$ pwd\r\n/fixture\r\nfixture@demo:~/fixture$ '}; break;
                    case 'ptyRead': value = {alive:true,seq:1}; break;
                    case 'ptyResize': value = {}; break;
                    case 'ptyCwd': value = {cwd:root,server:sid,alive:true,reported:true}; break;
                    case 'ptyInput': case 'ptySetCwd': case 'ptyClose': value={};break;
                    case 'jobs': value = {text:'17012|silicon-relax|RUNNING|compute|1|node01|16|00:32:00|'}; break;
                    case 'jobHistory': value={text:'17300|finished-fixture|COMPLETED|0:0|00:30:00|compute|1|8|node01|00:00:00'};break;
                    case 'jobUsage': value={text:'17300|finished-fixture|COMPLETED|2026-12-01T00:00|2026-12-01T00:30|00:30:00|1|8|00:00:00'};break;
                    case 'jobDetail':
                        if (process.env.RDT_WALLTIME_ONLY==='1') {value=require('./job-walltime-live.cjs').detail(args); break;}
                        if (process.env.RDT_PHASE3_ONLY==='1') {
                            value={text:args.scheduler==='pbs' ?
                                'Job Id: 17012.demo\n    job_state = R\n    Output_Path = demo:/fixture/reference/OUTCAR\n    Variable_List = PBS_O_WORKDIR=/fixture/refe\n\trence,PBS_O_HOME=/fixture\n' :
                                'JobId='+args.id+' JobName=silicon-md JobState='+(args.id==='17013' ? 'PENDING' : 'RUNNING')+
                                ' NumNodes=1 NumCPUs=16 RunTime=00:32:00 WorkDir=/fixture/reference StdOut=/fixture/reference/slurm-17012.out'};
                            break;
                        }
                        value = {text:'JobId=17012 JobName=silicon-relax JobState=RUNNING NumNodes=1 NumCPUs=16 RunTime=00:32:00 '+
                        (process.env.RDT_RELIABILITY_ONLY==='1' ? 'WorkDir=/fixture/Si relaxation StdOut=/fixture/Si relaxation/job.out' : 'WorkDir=/fixture StdOut=/fixture/slurm-17012.out')}; break;
                    case 'getPosition':
                        if (args.path===lockedPreview) {
                            reply(res,'application/json',JSON.stringify({error:'NEED_PASSWORD'}));return;
                        }
                        if (args.path===root+'/reader-position.log') {
                            reply(res,'application/json',JSON.stringify({error:'Saved position is unavailable'}));return;
                        }
                        value = {}; break;
                    case 'position': value = {}; break;
                    case 'editorRead': value = {text:files.get(args.path) || ''}; break;
                    case 'analysisRead': {
                        assert.ok(files.has(args.path));
                        const text=files.get(args.path);
                        value={text,size:Buffer.byteLength(text),streamed:true,wholeFile:true};break;
                    }
                    case 'editorSave': files.set(args.path,args.text);value={hash:'fixture-revision'};break;
                    case 'read': {
                        if (args.path===previewRace) {
                            const start=args.position==='start' || args.position==='offset' && args.offset===0;
                            const text=start ? logHead : logTail;
                            const size=logHeadBytes+Buffer.byteLength(logTail);
                            value={text,size,offset:start?0:logHeadBytes,length:Buffer.byteLength(text),
                                pageOffset:start?0:logPageCut,nextOffset:start?logPageCut:size,hasNext:start,
                                modified:1700000000000};
                            break;
                        }
                        const body=files.get(args.path) || '';
                        const size=Buffer.byteLength(body);
                        // The synthetic OUTCAR is ASCII and may exceed 2 MiB.
                        // Match the bounded initial reader without indexing it.
                        const offset=args.path===outcarPath&&args.position==='end'?Math.max(0,size-65536):0;
                        value={text:body.slice(offset),size,offset,length:size-offset,modified:1700000000000};
                        break;
                    }
                    case 'uploadPlan': value={existing:args.names.filter(name=>files.has(path.posix.join(args.dir,name)))}; break;
                    case 'uploadData':
                        if(args.files[0]?.name==='upload-cancel.txt' && calls.some(call=>call.action==='cancelUpload')) {
                            reply(res,'application/json',JSON.stringify({error:'上传已取消'}));return;
                        }
                        value={done:args.files.length}; break;
                    case 'cancelUpload': value={}; break;
                    case 'favorite': state.favorites.push({server:args.server,path:args.path,name:args.name});value=state;break;
                    case 'editFavorite': {
                        Object.assign(state.favorites.find(row=>row.server===args.server && row.path===args.path),args);
                        value=state;break;
                    }
                    case 'fileOperation': {
                        if (args.op==='mkdir') {value={};break;}
                        assert.equal(args.op,'rename');
                        if (files.has(args.target)) {
                            reply(res,'application/json',JSON.stringify({error:'当前目录已有同名文件或目录。'}));return;
                        }
                        assert.ok(files.has(args.path));
                        files.set(args.target,files.get(args.path));files.delete(args.path);
                        value={};break;
                    }
                    case 'list': {
                        if (process.env.RDT_RELIABILITY_ONLY==='1' && args.path===lammpsLog) {value={file:lammpsLog};break;}
                        if (process.env.RDT_RELIABILITY_ONLY==='1' && args.path==='/fixture/Si relaxation') {
                            assert.equal(args.noRecent,true);
                            value={path:args.path,entries:[]};break;
                        }
                        assert.ok(['/',root,refFolder,scfFolder].includes(args.path));
                        const entries=[...files].filter(([p])=>path.posix.dirname(p)===args.path).map(([p,text])=>({
                            name:path.posix.basename(p),size:Buffer.byteLength(text),dir:false,modified:1700000000000
                        }));
                        if (args.path===root && files.has(refOutcar)) entries.push({name:'reference',dir:true});
                        if (args.path===root && files.has(scfSource)) entries.push({name:'scf',dir:true});
                        if (args.path==='/') entries.push({name:'fixture',dir:true});
                        value={path:args.path,entries};
                        break;
                    }
                    case 'fileSystemCapacity': {
                        assert.ok(['/',root,refFolder,scfFolder].includes(args.path));
                        value={used:capacityUsed*1024**4,total:8*1024**4};
                        break;
                    }
                    case 'structureRead': {
                        assert.ok([dopingPath,lammpsLog,lammpsDump,lammpsPath,slabPath,cifPath,perovskitePath,crowdedPath,outsidePath,noCellPath,pdbRoundtrip,pickPath,overlapPath,flaggedPath,crossingPath,...Object.keys(cp2kFiles),...outputPaths].includes(args.path));
                        const text = files.get(args.path);
                        value = { text, size: Buffer.byteLength(text), mtime:1700000000 };
                        break;
                    }
                    case 'structureStat': {
                        if (process.env.RDT_RELIABILITY_ONLY==='1' && args.path==='/fixture/Si relaxation/job.out') {
                            assert.equal(args.noRecent,true);
                            reply(res,'application/json',JSON.stringify({error:'文件不存在'}));return;
                        }
                        if (/^\/fixture\/(?:KPOINTS|INCAR|POSCAR|CONTCAR)\.broken$/.test(args.path)) {
                            reply(res,'application/json',JSON.stringify({error:'文件不存在'}));return;
                        }
                        assert.ok([lammpsLog,lammpsDump,renamedDump,lammpsNoTime,source,slabPath,largePath,crowdedPath,outsidePath,outcarPath,oszicarPath,altOutcar,
                            linkPath,refOutcar,noCellPath,pdbRoundtrip,recoveryOrdinalPath,pickPath,overlapPath,flaggedPath,crossingPath,...spectralInputs,...Object.keys(electronicFiles),...Object.keys(cp2kFiles),...outputPaths].includes(args.path),'unexpected structureStat path '+args.path);
                        const gate = args.path===holdRead?.path ? holdRead : null;
                        if (gate) await gate.promise;
                        const token = args.path === largePath && ++largeStats > 1 ? 'b' : 'a';
                        value = { source: token.repeat(64), size: Buffer.byteLength(files.get(args.path)), mtime: 1700000000 };
                        break;
                    }
                    case 'structureDigest': {
                        const bytes=Buffer.from(files.get(args.path));
                        assert.ok(args.length>0 && args.length<=bytes.length);
                        value={hash:require('node:crypto').createHash('sha256').update(bytes.subarray(0,args.length)).digest('hex')};
                        break;
                    }
                    case 'structureChunk': {
                        assert.ok([lammpsLog,lammpsDump,renamedDump,lammpsNoTime,source, slabPath, largePath,outcarPath,oszicarPath,altOutcar,linkPath,refOutcar,noCellPath,recoveryOrdinalPath,...spectralInputs,...Object.keys(electronicFiles),...Object.keys(cp2kFiles),...outputPaths].includes(args.path));
                        assert.equal(args.source, (args.path === largePath && largeStats > 1 ? 'b' : 'a').repeat(64));
                        const bytes = Buffer.from(files.get(args.path));
                        assert.equal(args.size, bytes.length);
                        assert.equal(args.mtime, 1700000000);
                        assert.ok(args.offset >= 0 && args.length > 0 && args.offset + args.length <= bytes.length);
                        if ([largePath,outcarPath,cp2kLog].includes(args.path) && args.offset >= 1024 * 1024 && holdTail) await holdTail.promise;
                        if (args.path === largePath && args.offset >= 1024 * 1024 && args.source === 'a'.repeat(64)) {
                            reply(res,'application/json',JSON.stringify({error:'结构读取会话已过期，请重新打开文件'})); return;
                        }
                        value = { base64: bytes.subarray(args.offset, args.offset + args.length).toString('base64') };
                        break;
                    }
                    case 'structureClose': value = {closed:true}; break;
                    case 'cp2kCheck': {
                        assert.equal(args.directory,root);
                        assert.match(args.text,/&GLOBAL/);
                        if (args.text.includes('TYPO_TEST')) {
                            value={text:'CP2K version 9.1\n * found an unknown keyword TYPO_TEST in section GLOBAL *\nRDT_CP2K_EXIT=1\n'};
                            break;
                        }
                        assert.ok(args.dependencies.some(item=>item.value==='BASIS_MOLOPT'));
                        const checks=(args.libraryChecks ?? []).map((row,i)=>{
                            const suffix=/-q(\d+)$/i.exec(row.name)?.[1] ?? '-';
                            return 'RDT_LIB_'+i+'=ok\t17\t'+row.name+'\t'+suffix+'\t/fixture/cp2k data/'+row.files[0];
                        });
                        value={text:'CP2K version 9.1\ncp2kflags: omp libint\nSUCCESS, the input could be parsed correctly\nRDT_CP2K_EXIT=0\nRDT_DEP_0=ok\nRDT_DEP_1=ok\n'+checks.join('\n')};
                        break;
                    }
                    case 'structureExportProbe': {
                        assert.equal(args.source,source);
                        assert.equal(args.name,remoteName);
                        const target=path.posix.join(root,args.name);
                        assert.ok(!files.has(target),'the general fixture only tests new-file exports');
                        value={path:target,exists:false};
                        break;
                    }
                    case 'structureExport': {
                        assert.equal(args.source, source);
                        assert.ok(args.name === remoteName || /^stru-([23])\.vasp$/.test(args.name) || /^resume-[123]\.vasp$/.test(args.name));
                        if (args.name === 'resume-2.vasp' && interruption) {
                            interruption = false;
                            reply(res,'application/json',JSON.stringify({error:'connection reset'})); return;
                        }
                        const target = path.posix.join(root, args.name);
                        assert.ok(!files.has(target), 'the fixture never overwrites an existing file');
                        files.set(target, args.text);
                        value = { path: target };
                        break;
                    }
                    default: throw Error('unexpected RPC: ' + action);
                }
                reply(res, 'application/json', JSON.stringify({ value }));
                return;
            }
            const asset = pathname === '/' ? 'index.html' : pathname.slice(1);
            if (req.method === 'GET' && /^(?:index\.html|desktop-refresh\.css|interface\/[a-z0-9_-]+\.(?:js|mjs|css)|i18n\/[a-z0-9_.-]+\.(?:js|json)|vendor\/[a-z0-9_.-]+\.(?:js|css)|structure\/(?:vendor\/(?:moyo|spglib)\/|visual\/)?[a-z0-9_.-]+\.(?:mjs|css|wasm|json))$/i.test(asset)) {
                const type = asset.endsWith('.css') ? 'text/css' : asset === 'index.html' ? 'text/html'
                    : asset.endsWith('.wasm') ? 'application/wasm' : asset.endsWith('.json') ? 'application/json' : 'application/javascript';
                reply(res, type + '; charset=utf-8', await fs.readFile(path.join(web, asset)));
                assets.add(asset);
                return;
            }
            if (pathname !== '/favicon.ico') unexpected.push(req.method + ' ' + req.url);
            reply(res, 'text/plain', '', 404);
        } catch (err) {
            unexpected.push(err.message);
            reply(res, 'application/json', JSON.stringify({ error: err.message }), 500);
        }
    });
    return { server, files, calls, sse, assets, unexpected, state, transfer,
        deferRpc(action,path) {
            assert.equal(holdRpc,undefined);
            let release;
            holdRpc={action,path,promise:new Promise(resolve=>{release=resolve;}),release};
        },
        releaseRpc() {holdRpc?.release();holdRpc=undefined;},
        deferRead(target=source) {
            assert.equal(holdRead, undefined);
            let release;
            holdRead = {path:target,promise:new Promise(resolve=>{release=resolve;}),release};
        },
        releaseRead() { holdRead?.release(); holdRead = undefined; },
        deferTail() {
            let release;
            holdTail = {promise:new Promise(resolve => { release = resolve; }), release};
        },
        releaseTail() { holdTail?.release(); holdTail = undefined; }
    };
}

async function devtools(url) {
    const ws = new WebSocket(url);
    const waiting = new Map(), errors = [], dialogs = [];
    const commandTimeout = Number(process.env.RDT_CDP_TIMEOUT_MS) || 5000;
    let next = 0;
    ws.addEventListener('message', e => {
        const message = JSON.parse(e.data);
        if (message.method === 'Runtime.exceptionThrown') {
            const d = message.params.exceptionDetails;
            errors.push(d.exception?.description || d.text);
        }
        if (message.method === 'Page.javascriptDialogOpening') dialogs.push(message.params);
        const task = waiting.get(message.id);
        if (!task) return;
        waiting.delete(message.id);
        if (message.error) task.reject(Error(message.error.message));
        else task.resolve(message.result);
    });
    ws.addEventListener('close', () => {
        for (const task of waiting.values()) task.reject(Error('Chromium DevTools closed'));
        waiting.clear();
    });
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { ws.close(); reject(Error('DevTools did not open')); }, 5000);
        ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
        ws.addEventListener('error', () => { clearTimeout(timer); reject(Error('Cannot open DevTools')); }, { once: true });
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) throw Error('Chromium DevTools is not open');
        const id = ++next;
        const timer = setTimeout(() => { waiting.delete(id); reject(Error('DevTools timed out: ' + method)); }, commandTimeout);
        waiting.set(id, { resolve: result => { clearTimeout(timer); resolve(result); },
            reject: err => { clearTimeout(timer); reject(err); } });
        ws.send(JSON.stringify({ id, method, params }));
    });
    return { errors, dialogs, send, close: () => ws.close(), async eval(expression) {
        const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
        return result.value;
    } };
}

// Inspect the exported single-frame POSCAR independently of the renderer's parser.
function checkExport({ name, text }, expectedName) {
    assert.equal(name, expectedName);
    const lines = text.trimEnd().split(/\r?\n/);
    const numbers = line => line.trim().split(/\s+/).map(Number);
    assert.equal(lines.length, 10, 'one POSCAR header and exactly two coordinate rows');
    assert.equal(Number(lines[1]), 1);
    assert.deepEqual(lines.slice(2, 5).map(numbers), [[8, 0, 0], [0, 8, 0], [0, 0, 8]]);
    assert.match(lines[5].trim(), /^Si\s+O$/);
    assert.deepEqual(numbers(lines[6]), [1, 1]);
    assert.match(lines[7].trim(), /^(?:Direct|Cartesian)$/i);
    const cartesian = lines.slice(8).map(line => numbers(line).map(n => /^D/i.test(lines[7].trim()) ? 8 * n : n));
    assert.deepEqual(cartesian, [[4.75, 4, 2], [5, 4, 3]], 'selected middle frame with only atom 1 X edited');
    assert.doesNotMatch(text, /configuration\s*=/i, 'not an exported trajectory');
}

async function exercise(cdp, f) {
    const q = JSON.stringify;
    const screenshotDir=process.env.RDT_DOC_SCREENSHOTS;
    const englishInputs=process.env.RDT_DOC_ENGLISH_INPUTS==='1';
    const [warmup,steady,lowWindow,highWindow,figureView]=englishInputs
        ? ['Warmup','Equilibrium','Lower range','Upper range','Figure view']
        : ['升温','平衡','低能区','高能区','绘图视角'];
    const screenshotFilter=process.env.RDT_DOC_FILTER?.split(',');
    // Opt into companion English views while a synthetic workflow is on the same record.
    const englishViews=new Set((process.env.RDT_DOC_ENGLISH||'').split(',').filter(Boolean));
    async function auditEnglishView(name) {
        if (!process.env.RDT_DOC_AUDIT) return;
        const labels=await cdp.eval(`(()=>{
            if (window.rdtLocale?.language!=='en') return null;
            const out=new Set(),root=document.querySelector('dialog:modal:last-of-type')||document.body;
            const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
            for(let n=walker.nextNode();n;n=walker.nextNode()){
                const s=n.textContent.trim(),el=n.parentElement;
                if(!s||!el||!/[\\u4e00-\\u9fff]/u.test(s)||el.closest('script,style,pre,code,[data-rdt-verbatim]'))continue;
                const r=el.getBoundingClientRect();
                if(r.width&&r.height&&r.left<innerWidth&&r.top<innerHeight&&r.bottom>0&&r.right>0&&getComputedStyle(el).visibility==='visible')out.add(window.rdtLabelSamples?.get(n)||s.slice(0,230));
            }
            return [...out];
        })()`);
        if(labels)await fs.writeFile(path.join(screenshotDir,name+'.labels.json'),JSON.stringify(labels));
    }
    async function screenshot(name,selector,wide=false) {
        if (!screenshotDir || screenshotFilter && !screenshotFilter.includes(name)) return;
        if (wide) await cdp.send('Emulation.setDeviceMetricsOverride',{width:1560,height:1000,deviceScaleFactor:1,mobile:false});
        if (selector) await cdp.eval(`(() => {
            const positions = [];
            for (let node = document.querySelector(${q(selector)}); node; node = node.parentElement) {
                positions.push([node, node.scrollLeft, node.scrollTop]);
            }
            window.rdtCaptureScroll = positions;
        })()`);
        if (selector) await cdp.eval(`document.querySelector(${q(selector)})?.scrollIntoView({block:'nearest'})`);
        await cdp.eval(`document.head.append(Object.assign(document.createElement('style'),
            {id:'fixture-capture-style',textContent:'#messages .toast{visibility:hidden}'}))`);
        try {
            await cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
            const shotDialog=name.startsWith('input-demo-')?'dialog.input-start':name.startsWith('energy-')?'.ec-dialog':name.startsWith('lab290-')?'.cp2k-lab':name.startsWith('lammps-flow-')?'dialog.sc-lammps':'';
            const clip=shotDialog && await cdp.eval(`(()=>{
                const rect=document.querySelector(${q(shotDialog+'[open]')})?.getBoundingClientRect();
                return rect&&{x:rect.x,y:rect.y,width:rect.width,height:rect.height,scale:1};
            })()`);
            const {data}=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,...(clip?{clip}:{})});
            await fs.mkdir(screenshotDir,{recursive:true});
            await fs.writeFile(path.join(screenshotDir,name+'.png'),Buffer.from(data,'base64'));
            await auditEnglishView(name);
            if (englishViews.has(name) && await cdp.eval('window.rdtLocale.language')==='zh-CN') {
                const capture=async locale=>{
                    await cdp.eval('window.rdtLocale.setLanguage('+q(locale)+')');
                    await cdp.eval('document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))');
                };
                try {
                    if(process.env.RDT_DOC_AUDIT)await cdp.eval(`(()=>{
                        window.rdtLabelSamples=new Map();
                        const it=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
                        for(let n=it.nextNode();n;n=it.nextNode())if(/[\\u4e00-\\u9fff]/u.test(n.textContent))window.rdtLabelSamples.set(n,n.textContent.trim());
                    })()`);
                    await capture('en');
                    if (selector) await cdp.eval('document.querySelector('+q(selector)+')?.scrollIntoView({block:"nearest"})');
                    const english=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true});
                    await fs.writeFile(path.join(screenshotDir,name.replace(/-zh$/,'')+'-en.png'),Buffer.from(english.data,'base64'));
                    await auditEnglishView(name.replace(/-zh$/,'')+'-en');
                } finally {await cdp.eval('delete window.rdtLabelSamples');await capture('zh-CN');}
            }
        } finally {
            await cdp.eval('document.querySelector("#fixture-capture-style")?.remove()');
            if (wide) await cdp.send('Emulation.clearDeviceMetricsOverride');
            if (selector) await cdp.eval('for (const [node, x, y] of window.rdtCaptureScroll) node.scrollTo(x, y); delete window.rdtCaptureScroll');
        }
    }
    const wait = (label, expr, timeout) => until(label, () => cdp.eval(expr), timeout);
    const openToolGroup = `for (const group of [node.closest('.swb-tool-group'),node.closest('.swb-appearance'),node.closest('.swb-tool-card')]) {
        if (group && group.firstElementChild !== node) {
            if (group.getAttribute('role') === 'tabpanel') document.getElementById(group.getAttribute('aria-labelledby'))?.click();
            group.open = true;
        }
    }`;
    const click = selector => cdp.eval(`(() => { const node = document.querySelector(${q(selector)}); if (!node || node.matches(':disabled')) throw Error('Missing or disabled target: ' + ${q(selector)}); ${openToolGroup} node.click(); })()`);
    const clickText = (selector, label) => cdp.eval(`(() => {
        const node = [...document.querySelectorAll(${q(selector)})].find(n => n.textContent.trim() === ${q(label)});
        if (!node || node.matches(':disabled') || node.closest('[hidden]')) throw Error('Missing or disabled target: ' + ${q(label)});
        ${openToolGroup}
        node.click();
    })()`);
    const button = label => clickText('.swb button:not([role=tab])', label);
    const atomTableTab=()=>clickText('.swb [role=tab]','原子表');
    const openAtomCriteria=async()=>{
        await atomTableTab();
        const panel='.swb-atom-table .swb-particle-selection';
        if(!await cdp.eval('document.querySelector("'+panel+'")?.open'))await click(panel+' > summary');
        await wait('criteria visible in atom table','!!document.querySelector("'+panel+' [role=status]")?.offsetWidth');
    };
    const restoreQuick=async()=>{
        await wait('workbench can open session manager','[...document.querySelectorAll(".swb button")].some(node=>node.textContent==="会话管理" && !node.disabled)');
        await button('会话管理');await set('已保存会话','quick');await button('恢复所选会话');
    };
    const nav = label => cdp.eval(`(() => {
        const node = [...document.querySelectorAll('#sidebar button')].find(n => n.textContent.endsWith(${q(label)}));
        if (!node) throw Error('Missing navigation: ' + ${q(label)}); node.click();
    })()`);
    const openSource = () => clickText('#fileList .open .fileName', 'XDATCAR');
    const field = (label, scope='.swb') => `([...document.querySelectorAll(${q(scope+' label')})].find(n => n.firstElementChild?.textContent === ${q(label)})?.control)`;
    const set = (label, value, scope) => cdp.eval(`(() => {
        const node = ${field(label,scope)};
        if (!node || node.matches(':disabled') || node.closest('[hidden]')) throw Error('Missing or disabled field: ' + ${q(label)});
        node.value = ${q(String(value))};
        node.dispatchEvent(new Event('input', { bubbles: true }));
        node.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    const checkLinkedInset=async(scope,missing,matched,caption)=>{
        await click(scope+' .rs-studio-open');
        await wait('source chart and layout action','document.querySelector(".rs-studio img")?.naturalWidth>0');
        await click('.rs-studio [data-rs=board]');
        await wait('linked plot in figure board','document.querySelector(".sc-board img")?.naturalWidth>0 && document.querySelector("[data-rs=board-auto]")?.offsetWidth');
        const load=async i=>{
            await cdp.eval(`(()=>{const n=document.querySelector("[data-rs=board-point]");n.value=${i};
                n.dispatchEvent(new Event('input'));n.dispatchEvent(new Event('change'));})()`);
            await click('[data-rs=board-auto]');
        };
        await load(missing);
        await wait('unmatched point cannot borrow a neighboring frame','document.querySelector("[data-rs=board-status]")?.textContent.includes("没有可核实")');
        await load(matched);
        try{await wait('exact linked point inserts a structure','document.querySelector("[data-rs=board-caption-0]")?.value',3200);}
        catch(e){throw Error(await cdp.eval('["status","error","values"].map(k=>document.querySelector("[data-rs=board-"+k+"]")?.textContent).join(" / ")')+' '+e.message);}
        assert.equal(await cdp.eval('document.querySelector("[data-rs=board-caption-0]").value'),caption);
        await click('.sc-board [data-rs=close]');await click('.rs-studio [data-rs=close]');
    };
    const chooseAtom = async () => { await set('原子序号（从 1 开始）', 1); await button('选择'); };
    const setRanges=(bounds)=>cdp.eval(`(() => {
        const rows=[...document.querySelectorAll('.swb-periodic-axis')];
        ${q(bounds)}.forEach((pair,i)=>[...rows[i].querySelectorAll('input')].forEach((node,j)=>node.value=pair[j]));
        rows[0].querySelector('input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    })()`);
    const setImageRadius=async(axis,radius)=>{
        // Exercise the visual-only mirror ranges saved by earlier versions.
        await button('保存会话');
        await cdp.eval(`(() => {
            const key='rdt.structure.session.v1:'+JSON.stringify([structureSession.server,structureSession.path]);
            const snapshot=JSON.parse(localStorage.getItem(key));
            snapshot.periodicView.ranges[${'abc'.indexOf(axis)}]=[${-radius},${radius+1}];
            localStorage.setItem(key,JSON.stringify(snapshot));
        })()`);
        await restoreQuick();
        await wait('visual-only range restored','document.querySelector(".swb-status")?.textContent.includes("已恢复")');
        await button('适应窗口');
    };
    const xyz = () => cdp.eval(`[${['X', 'Y', 'Z'].map(label => `${field(label)}.valueAsNumber`).join(',')}]`);
    const readOnly = () => cdp.eval(`${field('X')}.matches(':disabled')`);
    const frame = (ordinal, id) => wait(`frame ${ordinal}, original ID ${id}`, `(() => {
        const label = document.querySelector('.swb-frame-label');
        return label?.textContent.includes(${q(`第 ${ordinal} / 3 帧 · 原始步号 ${id}`)});
    })()`);
    const reads = () => f.calls.filter(c => c.action === 'structureStat');
    const exports = () => f.calls.filter(c => c.action === 'structureExport').map(c => c.args);
    const saves = () => cdp.eval('window.fixture.saves');
    const canvasImage = () => cdp.eval('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(document.querySelector(".swb-canvas").toDataURL()))))');
    const listing = () => wait('XDATCAR in the normal file list', '!!document.querySelector("#fileList .open")');
    const visibleWorkbenchTools = `(() => {
        const view=document.querySelector('.swb-view').getBoundingClientRect();
        const canvas=document.querySelector('.swb-view > canvas').getBoundingClientRect();
        const tools=document.querySelector('.swb-inspector-shell').getBoundingClientRect();
        const tabs=[...document.querySelectorAll('.swb-inspector-shell [role=tab]')].map(tab=>tab.getBoundingClientRect());
        return canvas.top<365 && canvas.bottom<=innerHeight+1 && canvas.width>=420 && tools.width>=215 &&
            tools.left>=view.right && Math.abs(tools.top-view.top)<=1 && tabs.length===5 &&
            tabs.every(tab=>tab.width>0 && tab.left>=tools.left && tab.right<=tools.right+1 && tab.bottom<innerHeight-100);
    })()`;

    if (outputCheck) {
        await outputCheck({cdp,f,files:f.files,wait,until,nav,assert,click,button,clickText,set,field,outcarStep,openAtomCriteria,
            sid,screenshot,source,listing,openSource,frame,saves});
        assert.deepEqual(f.unexpected, [], 'no requests outside the output fixture contract');
        assert.deepEqual(cdp.errors, [], 'no uncaught browser errors');
        return;
    }
    if (process.env.RDT_APP_THEME_ONLY==='1') {
        await require('./app-theme-live.cjs')({cdp,wait,click,assert,screenshot,listing,sid,root,openSource,frame,canvasImage,files:f.files,noCellPath});
        assert.deepEqual(cdp.errors, [], 'no uncaught exceptions in the app theme');
        assert.deepEqual(f.unexpected, [], 'no requests outside the desktop fixture');
        return;
    }
    if (process.env.RDT_READING_ONLY==='1') {
        await require('./reading-live.cjs')({cdp,wait,click,nav,assert,screenshot,listing,sid,root});
        assert.deepEqual(cdp.errors, [], 'no uncaught exceptions during reading checks');
        assert.deepEqual(f.unexpected, [], 'no additional native or remote requests from help');
        return;
    }
    if (process.env.RDT_TRAJECTORY_MILESTONES_ONLY==='1') return require('./trajectory-milestones-live.cjs')({cdp,wait,assert,click,set,button});
    if (process.env.RDT_PHYSICAL_COMPARISON_ONLY==='1') return require('./physical-comparison-live.cjs')({cdp,f,wait,nav,assert,click,button,clickText,set,field,listing,saves,sid,eventTrajectory,noCellPath});
    if (process.env.RDT_DISPLACEMENT_ONLY==='1')
        return require('./atom-displacement-live.cjs')({cdp,f,wait,nav,assert,click,button,set,field,listing,saves,sid,eventTrajectory,openAtomCriteria});
    if (process.env.RDT_TRAJECTORY_KERNEL_ONLY==='1') {
        await require('./trajectory-kernel-live.cjs')({cdp,f,wait,nav,assert,click,clickText,listing,saves,sid,eventTrajectory});
        await require('./trajectory-worker-cancel-live.cjs')({cdp,assert});
        assert.deepEqual(cdp.errors,[],'no uncaught exceptions in trajectory analysis');
        assert.deepEqual(f.unexpected,[],'no additional requests for the kernel');
        return;
    }
    if (process.env.RDT_MSD_CLOCK_ONLY==='1' || process.env.RDT_MSD_IMAGES_ONLY==='1' ||
        process.env.RDT_MSD_LAGS_ONLY==='1' || process.env.RDT_PATH_IMAGES_ONLY==='1')
        return require('./msd-clock-live.cjs')({cdp,f,wait,nav,assert,click,button,clickText,set,field,listing,saves,sid,eventTrajectory,openAtomCriteria});
    if (process.env.RDT_ENTRY_REFRESH_ONLY==='1') return require('./entry-refresh-live.cjs')({cdp,wait,assert,f,clickText});
    if (process.env.RDT_DIRECTORY_SEARCH_ONLY==='1') return require('./directory-search-live.cjs')({cdp,wait,assert,click,sid,screenshot});
    if (process.env.RDT_SELECTION_BOX_HISTORY_ONLY==='1') return require('./selection-box-history-live.cjs')({cdp,wait,nav,assert,button,click,field});
    if (process.env.RDT_SOURCE_FAMILY_HIGHLIGHT_ONLY==='1') return require('./source-family-highlight-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_SELECTION_UNIFIED_ONLY==='1') return require('./selection-unified-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_AXIS_RANGE_ONLY==='1') return require('./axis-range-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set});
    if (process.env.RDT_VACUUM_DISPLAY_ONLY==='1') return require('./vacuum-display-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_SELECTION_VISIBILITY_HISTORY_ONLY==='1') return require('./selection-visibility-history-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_SELECTION_PREVIEW_ONLY==='1') return require('./selection-preview-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_RESERVED_ATOMS_ONLY==='1') return require('./reserved-atoms-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab});
    if (process.env.RDT_EDIT_HISTORY_ONLY==='1') return require('./edit-history-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,atomTableTab,setRanges});
    if (process.env.RDT_ATOM_SUBSTITUTION_ONLY==='1') return require('./atom-substitution-live.cjs')({cdp,wait,nav,assert,button,clickText,set});
    if (process.env.RDT_SITE_OCCUPANCY_ONLY==='1') return require('./site-occupancy-live.cjs')({cdp,wait,nav,assert,button,clickText,set,until});
    if (process.env.RDT_CP2K_RESEARCH_ONLY==='1') return require('./cp2k-research-live.cjs')({cdp,wait,nav,assert});
    if (process.env.RDT_TERMINAL_TABS_ONLY==='1'||process.env.RDT_TERMINAL_DIRECTORY_ONLY==='1') return require('./terminal-tabs-live.cjs')({cdp,wait,nav,click,assert,sid,screenshot});
    if (process.env.RDT_RESULT_RESIZE_ONLY==='1') return require('./structure-result-resize-live.cjs')({cdp,wait,assert,click,clickText,button,set,listing,openSource,frame,screenshot});
    if (process.env.RDT_WORKSPACE_TABS_ONLY==='1') return require('./workspace-tabs-live.cjs')({cdp,f,wait,until,nav,assert,click,clickText,button,set,field,sid,root,listing,openSource,frame,cp2kFiles,screenshot,chooseAtom,xyz});
    if (process.env.RDT_INPUT_START_ONLY==='1'||process.env.RDT_INPUT_GUIDANCE_ONLY==='1') return require('./input-start-live.cjs')({cdp,wait,nav,assert,screenshot,click,clickText});
    if (process.env.RDT_INPUT_SAVE_ONLY==='1') return require('./input-save-live.cjs')({cdp,wait,assert,click});
    if (process.env.RDT_POTENTIAL_SAVE_ONLY==='1') return require('./potential-save-live.cjs')({cdp,wait,assert,click});
    if (process.env.RDT_ANALYSIS_SAVE_ONLY==='1') return require('./analysis-save-live.cjs')({cdp,wait,assert,click});
    if (process.env.RDT_GENERATOR_LAYOUT_ONLY==='1') return require('./generator-layout-live.cjs')({cdp,wait,assert,screenshot,click});
    if (process.env.RDT_WB08_VASP_ONLY==='1') return (await import('./test_wb08_vasp_live.mjs')).default({cdp,f,wait,nav,assert,click,clickText});
    if (process.env.RDT_CP2K_TASK_PICKER_ONLY==='1') return require('./cp2k-task-picker-live.cjs')({cdp,wait,nav,assert,click,screenshot});
    if (process.env.RDT_VASP_TASK_PICKER_ONLY==='1') return require('./vasp-task-picker-live.cjs')({cdp,wait,nav,assert,click,screenshot});
    if (process.env.RDT_LAMMPS_TASK_PICKER_ONLY==='1') return require('./lammps-task-picker-live.cjs')({cdp,wait,nav,assert,click,screenshot});
    if (process.env.RDT_POTENTIAL_TASK_PICKER_ONLY==='1') return require('./potential-task-picker-live.cjs')({cdp,wait,nav,assert,click,screenshot});
    if (process.env.RDT_POTENTIAL_MD_SETTINGS_ONLY==='1') return require('./potential-md-settings-live.cjs')({cdp,wait,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_MD_STUDY_ONLY==='1') return require('./potential-md-study-live.cjs')({cdp,wait,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_QUEUE_ONLY==='1') return require('./potential-queue-live.cjs')({cdp,wait,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_THEME_ONLY==='1') return require('./potential-theme-live.cjs')({cdp,wait,assert,screenshot,click});
    if (process.env.RDT_CUSTOM_POTENTIAL_ONLY==='1') return require('./potential-custom-live.cjs')({cdp,wait,nav,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_CATALOG_ONLY==='1') return require('./potential-catalog-live.cjs')({cdp,wait,nav,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_PROPERTIES_ONLY==='1') return require('./potential-properties-live.cjs')({cdp,wait,nav,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_RESEARCH_ONLY==='1') return require('./potential-research-live.cjs')({cdp,wait,nav,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_RULES_ONLY==='1') return require('./potential-rules-live.cjs')({cdp,wait,nav,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_SUPERCELL_ONLY==='1') return require('./potential-supercell-live.cjs')({cdp,wait,nav,assert,screenshot,click});
    if (process.env.RDT_POTENTIAL_ONLY==='1') return require('./potential-workbench-live.cjs')({cdp,wait,nav,assert,screenshot,click});
    if (process.env.RDT_ENERGY_ONLY==='1') return require('./energy-calculator-live.cjs')({cdp,wait,nav,assert,screenshot,click,clickText,listing,openSource,frame,saves});
    if (process.env.RDT_CP2K_LAB_ONLY==='1') return require('./cp2k-lab-live.cjs')({cdp,wait,nav,assert,screenshot});
    if (process.env.RDT_CP2K_LESSONS_ONLY==='1') return require('./cp2k-lessons-live.cjs')({cdp,wait,nav,assert});
    if (process.env.RDT_CP2K_LINKED_XYZ_ONLY==='1') return require('./cp2k-linked-xyz-live.cjs')({cdp,f,wait,nav,assert,click,clickText,set,field,button,sid,root,cp2kFiles});
    if (process.env.RDT_CP2K_KIND_CONFLICT_ONLY==='1') return require('./cp2k-kind-conflict-live.cjs')({cdp,wait,nav,assert,button,clickText,set});
    if (process.env.RDT_EXPORT_GEOMETRY_ONLY==='1') return require('./export-geometry-live.cjs')({cdp,wait,nav,assert,button,clickText,set});
    if (process.env.RDT_VIEW_CUBE_ONLY==='1') return require('./view-cube-live.cjs')({cdp,wait,nav,assert,button,screenshot,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_STYLE_CUTOFF_ONLY==='1') return require('./style-cutoff-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field});
    if (process.env.RDT_HANDOFF_AUDIT_ONLY==='1') return require('./handoff-audit-live.cjs')({cdp,f,wait,nav,assert,click});
    if (process.env.RDT_PROJECT_PROOF_ONLY==='1') return require('./project-proof-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,field,sid,source,listing,openSource,frame});
    if (process.env.RDT_SECTION_PLANES_ONLY==='1') return require('./section-planes-live.cjs')({cdp,wait,nav,assert});
    if (process.env.RDT_RIGID_SELECTION_ONLY==='1') return require('./rigid-selection-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab});
    if (process.env.RDT_RUNTIME_EVIDENCE_ONLY==='1') return require('./runtime-evidence-live.cjs')({cdp,wait,nav,assert,click,clickText});
    if (process.env.RDT_SOLVENT_SHELL_ONLY==='1') return require('./solvent-shell-live.cjs')({cdp,wait,nav,assert,click,clickText});
    if (process.env.RDT_LOCAL_PLANE_ONLY==='1') return require('./local-plane-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_VASP_CONVERGENCE_ONLY==='1') return require('./vasp-convergence-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,field,sid,screenshot,source,listing,openSource,frame});
    if (process.env.RDT_DENSE_ELECTRONIC_ONLY==='1') return require('./dense-electronic-live.cjs')({cdp,f,wait,clickText,assert,sid,root,electronicFiles});
    if (process.env.RDT_VACUUM_SIDE_ONLY==='1') return require('./vacuum-side-live.cjs')({cdp,f,wait,clickText,assert,sid,root,electronicFiles});
    if (process.env.RDT_CP2K_WFN_ONLY==='1') return require('./cp2k-wfn-live.cjs')({cdp,f,wait,assert,click,clickText,set,sid,root,cp2kFiles,saves});
    if (process.env.RDT_CP2K_SCF_COVERAGE_ONLY==='1') return require('./cp2k-scf-coverage-live.cjs')({cdp,f,wait,nav,assert,click,sid,root});
    if (process.env.RDT_CP2K_BAND_SOURCE_ONLY==='1') return require('./cp2k-band-source-live.cjs')({cdp,f,wait,nav,assert,click,clickText,saves,root,cp2kFiles});
    if (process.env.RDT_CP2K_VIBRATION_SOURCE_ONLY==='1') return require('./cp2k-vibration-source-live.cjs')({cdp,f,wait,nav,assert,click,clickText,saves,root,cp2kFiles});
    if (process.env.RDT_PINNED_MEASUREMENTS_ONLY==='1') return require('./pinned-measurements-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_DRAFT_RECOVERY_ONLY==='1') return require('./draft-recovery-race-live.cjs')({cdp,f,wait,nav,assert,button,click,set,field,source,listing,openSource,frame,chooseAtom,xyz});
    if (process.env.RDT_ANALYSIS_CATALOGUE_ONLY==='1') return require('./analysis-catalogue-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,listing,openSource,frame});
    if (process.env.RDT_COMPARE_STEPS_ONLY==='1') return require('./step-comparison-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,field,listing,openSource,frame,largePath,largeTrajectory,sid});
    if (process.env.RDT_COMPARE_COPY_ONLY==='1') return require('./working-copy-comparison-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,field,listing,openSource,frame,chooseAtom,xyz,screenshot});
    if (process.env.RDT_SESSION_EXPORT_ONLY==='1') return require('./session-export-review-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,field,source,listing,openSource,frame,chooseAtom,xyz,saves});
    if (process.env.RDT_REMOTE_BATCH_JOURNAL_ONLY==='1') return require('./remote-batch-journal-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,source,listing,openSource,frame});
    if (process.env.RDT_BATCH_AUDIT_ONLY==='1') return require('./batch-audit-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,field,sid,screenshot,source,listing,openSource,frame});
    if (process.env.RDT_PREVIOUS_INSPECTION_ONLY==='1') return require('./previous-inspection-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,field,source,sid,listing,openSource,frame});
    if (process.env.RDT_STRUCTURE_RECOVERY_ONLY==='1') return require('./structure-recovery-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,field,source,sid,listing,openSource,frame});
    if (process.env.RDT_DIRECTED_VIEWS_ONLY==='1') return require('./directed-views-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_STRUCTURE_AXIS_ROTATION_ONLY==='1') return require('./structure-axis-rotation-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_MEASUREMENT_SCOPE_ONLY==='1') return require('./measurement-scope-live.cjs')({cdp,wait,nav,assert,button,click,clickText,set,field,atomTableTab,setRanges});
    if (process.env.RDT_STRUCTURE_OVERWRITE_ONLY==='1') return require('./structure-overwrite-live.cjs')({cdp,f,wait,nav,assert,button,click,clickText,set,source,sid,listing,openSource,frame});
    if (process.env.RDT_ATOM_NUMBERS_ONLY==='1') return require('./atom-numbers-live.cjs')({cdp,wait,nav,assert,click,clickText,button,set,field,atomTableTab,setRanges});
    if (process.env.RDT_LOCAL_ORDER_KERNEL_ONLY==='1') {
        await wait('home ready','!!document.querySelector("#downloadsHome")');
        await require('./local-order-kernel-live.cjs')({cdp,wait,assert,click});
        assert.deepEqual(cdp.errors,[]);
        assert.deepEqual(f.unexpected,[]);
        return;
    }
    if (process.env.RDT_NETWORK_CONTINUITY_ONLY==='1') {
        await wait('home ready','!!document.querySelector("#downloadsHome")');
        await require('./trajectory-network-live.cjs')({cdp,wait,assert,click});
        assert.deepEqual(cdp.errors,[]);
        assert.deepEqual(f.unexpected,[]);
        return;
    }
    if (process.env.RDT_TRAJECTORY_CONTINUITY_ONLY==='1') {
        await wait('home ready','!!document.querySelector("#downloadsHome")');
        for (const suite of ['continuity','gaps','identity']) {
            await require('./trajectory-'+suite+'-live.cjs')({cdp,wait,assert,click,button,set});
        }
        assert.deepEqual(cdp.errors,[]);
        assert.deepEqual(f.unexpected,[]);
        return;
    }
    if (process.env.RDT_DYNAMICS_ONLY==='1') return require('./dynamics-review-live.cjs')({cdp,wait,nav,assert,click,button,set,saves});
    if (process.env.RDT_ROUND2_SI_ONLY==='1') return require('./si-reference-live.cjs')({cdp,f,wait,nav,assert,click});
    if (process.env.RDT_WB07_INPUT_ONLY==='1'||process.env.RDT_WB07_ROUTES_ONLY==='1')
        return require('./wb07-input-live.cjs')({cdp,f,wait,nav,assert,click,clickText});
    if (process.env.RDT_CALCULATION_ENTRY_ONLY==='1') return require('./calculation-input-entry-live.cjs')({cdp,f,wait,nav,assert,click,button,listing,openSource,frame});
    if (process.env.RDT_NEW_STRUCTURE_ONLY==='1') return require('./new-structure-live.cjs')({cdp,f,wait,nav,assert,click});
    if (process.env.RDT_ARTIFACT_HANDOFF_ONLY==='1') return require('./artifact-handoff-live.cjs')({cdp,f,wait,nav,assert});
    if (process.env.RDT_RELEASE_ABOUT_ONLY==='1') return require('./release-about-live.cjs')({cdp,f,wait,nav,assert});
    if (process.env.RDT_DESIGN_ONLY==='1') {
        f.files.set(outcarPath,testOutcar);f.files.set(cp2kLog,cp2kFiles[cp2kLog]);f.files.set(lammpsLog,lammpsTranscript);
        for (const [name,value] of Object.entries(electronicFiles)) f.files.set(name,value);
        await require('./desktop-design-live.cjs')({cdp,f,wait,click,button,clickText,field,set,screenshot,assert,
            nav,listing,sid,root,source,refFolder,testOutcar,outcarStep,outcarPath,cp2kLog,cp2kInput,cp2kFiles,lammpsLog});
        return;
    }
    if (process.env.RDT_TRAJECTORY_RETRY_ONLY==='1') return require('./trajectory-retry-live.cjs')({cdp,f,wait,assert,click,button,set,chooseAtom,sid,largePath});
    if (process.env.RDT_STUDIO_ONLY==='1') {
        await require('./workspace-live.cjs')({cdp,wait,click,button,clickText,field,set,screenshot,assert,canvasImage});
        return;
    }
    const wb09Modes=['cp2k','vasp','lammps','snapshot','catalog']
        .filter(name=>process.env['RDT_WB09_'+name.toUpperCase()+'_ONLY']==='1');
    const wb10Modes=['cp2k','cp2k-b','vasp','lammps','report','catalog','recipe','multiwfn']
        .filter(name=>process.env['RDT_WB10_'+name.toUpperCase().replaceAll('-','_')+'_ONLY']==='1');
    const wb11Flow=process.env.RDT_WB11_FLOW_ONLY==='1';
    const wb12Modes=['home','catalog'].filter(name=>process.env['RDT_WB12_'+name.toUpperCase()+'_ONLY']==='1');
    assert.ok(wb09Modes.length+wb10Modes.length+Number(wb11Flow)+wb12Modes.length<=1,'Choose one WB09 through WB12 renderer suite per run');
    const wb09Mode=wb09Modes[0], wb10Mode=wb10Modes[0], wb12Mode=wb12Modes[0];
    if (wb09Mode || wb10Mode || wb11Flow || wb12Mode || process.env.RDT_WB08_ENGINE_ENTRIES_ONLY==='1' || process.env.RDT_LOCAL_ONLY==='1' || process.env.RDT_PHASE3_ONLY==='1' || process.env.RDT_STRUCTURE_ROUNDTRIP_ONLY==='1') {
        const room=require('../electron/local-workspace.js').createLocalWorkspace();
        const folder=await fs.mkdtemp(path.join(os.tmpdir(),'workbench-local-'));
        const demo=path.join(folder,'Simulation files');
        try {
            await fs.mkdir(demo);
            await fs.mkdir(path.join(demo,'reference'));
            for (const [name,text] of Object.entries({OUTCAR:testOutcar,XDATCAR:xdatcar,'silicon.inp':cp2kFiles[root+'/silicon.inp'],
                'run-01.out':cp2kFiles[cp2kLog],'log.lammps':lammpsTranscript,'dump.production':lammpsSnapshots,
                'notes.txt':'<b>plain text only</b>','reference/SrTiO3.vasp':perovskite}))
                await fs.writeFile(path.join(demo,name),text);
            let pairingDemo=false,original;
            // Selected by the test runner only, never by a renderer-supplied path.
            let localTaskFiles=['notes.txt'];
            const localTaskSelection=async names=>{
                if(names.includes('table.csv'))await fs.writeFile(path.join(demo,'table.csv'),'step,E\n0,1\n1,3\n');
                if(names.includes('demo.mathpc.zip')){
                    const {plotArchive}=await import('../web/structure/plot-package.mjs');
                    const pkg=await plotArchive({curves:[{x:[0,1,2],y:[1,3,4],label:'Y',color:'#113355'}]},{});
                    await fs.writeFile(path.join(demo,'demo.mathpc.zip'),new Uint8Array(await pkg.arrayBuffer()));
                }
                localTaskFiles=names;
            };
            localExercise=async(action,data)=>{
                if(process.env.RDT_LOCAL_RECOVERY_ONLY==='1' && action==='pair-fixture'){
                    pairingDemo=data;return {};
                }
                if(action==='pick' && data?.server){
                    if(data.pair===null)return original;
                    return room.group(data.server,data.pair);
                }
                if(action==='pick' && data==='files' && pairingDemo)
                    return original=await room.select(['OUTCAR','XDATCAR','log.lammps','notes.txt','missing.xyz']
                        .map(name=>path.join(demo,name)),'files');
                if(action==='pick' && data==='files' && process.env.RDT_LOCAL_TASKS_ONLY==='1')
                    return room.select(localTaskFiles.map(name=>path.join(demo,name)),data);
                if(action==='pick' && data==='files' && (wb10Mode || wb09Mode || wb11Flow || wb12Mode || process.env.RDT_WB08_ENGINE_ENTRIES_ONLY==='1'))
                    return room.select(localTaskFiles.map(name=>path.join(demo,name)),data);
                if (action==='pick') return data==='close' ? {closed:true} : room.select(data==='files' ?
                    [path.join(demo,'OUTCAR'),path.join(demo,'XDATCAR')] : [demo],data);
                return room.read(action,data,1);
            };
            await wait('local fixture homepage','!!document.querySelector("#downloadsHome")');
            await cdp.eval(`(() => {
                const bridge=async(...args)=>{
                    const v=await (await fetch('/fixture-local',{method:'POST',body:JSON.stringify(args)})).json();
                    if (v.bytes) v.bytes=Uint8Array.from(atob(v.bytes),c=>c.charCodeAt(0));
                    return v;
                };
                Object.assign(window.rdtNative,{pickLocal:kind=>bridge('pick',kind),readLocal:bridge});
            })()`);
            const open=name=>click('.local-name[title="'+name+'"]');
            const ready=()=>wait('local folder indexed','document.querySelectorAll(".local-row").length===8 && !document.querySelector(".local-desk").inert');
            const back=async()=>{await cdp.eval('leaveStructure()');await ready();};
            const capture=async(a,b,selector)=>{
                await screenshot(a,selector,true);
                await cdp.eval('window.rdtLocale.setLanguage("en")');
                await screenshot(b,selector,true);
                await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
            };
            const before=f.calls.length;
            if (wb12Mode) {
                if (process.platform==='win32') await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
                if (wb12Mode==='catalog') {
                    await nav('本地');await wait('local file actions','!!document.querySelector("#localFolder")');
                }
                return await require('./test_wb12_'+wb12Mode+'_live.cjs')({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection,
                    ready,open,back,nav,button,clickText,set,screenshot});
            }
            await nav('本地');await wait('local file actions','!!document.querySelector("#localFolder")');
            if (process.env.RDT_LOCAL_TASKS_ONLY==='1')
                return await require('./local-tasks-live.cjs')({cdp,wait,click,assert,screenshot,ready,localTaskSelection});
            if(wb11Flow) return await require('./test_wb11_flow_live.cjs')({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection,screenshot});
            if (wb10Mode) return await require('./wb10-'+wb10Mode+'-live.cjs')({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection,
                ready,open,back,nav,button,clickText,set,screenshot});
            if (wb09Mode) return await require('./wb09-'+wb09Mode+'-live.cjs')({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection,
                ready,open,back,nav,button,clickText,set,screenshot});
            if (process.env.RDT_WB08_ENGINE_ENTRIES_ONLY==='1')
                return await require('./wb08-engine-entries-live.cjs')({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection});
            await click('#localFiles');
            await wait('file scope','document.querySelectorAll(".local-row").length===2');
            await click('#localFolder');await ready();
            if (process.env.RDT_WB08_FEATURES_ONLY==='1') return await require('./wb08-features-live.cjs')({assert,cdp,click,wait,f});
            if (process.env.RDT_STRUCTURE_ROUNDTRIP_ONLY==='1')
                return await require('./structure-roundtrip-live.cjs')({fs,path,assert,cdp,click,open,wait,button,clickText,set,demo});
            if (process.env.RDT_LOCAL_RECOVERY_ONLY==='1') return await require('./local-recovery-live.cjs')({assert,cdp,click,open,wait,screenshot});
            if (process.env.RDT_PHASE3_ONLY==='1') {
                await require(process.env.RDT_FEATURE_INTENT_ONLY==='1' ? './feature-intent-live.cjs' : process.env.RDT_WORKBENCH_TIPS_ONLY==='1' ? './workbench-tips-live.cjs' : process.env.RDT_RECIPE_REGIONS_ONLY==='1' ? './next-modeling/recipe-regions-live.cjs' : process.env.RDT_RESEARCH_EXTENSION_ONLY==='1' ? './research-extension-live.cjs' : process.env.RDT_REACTION_FREE_ENERGY_ONLY==='1' ? './reaction-free-energy-live.cjs' : process.env.RDT_WALLTIME_ONLY==='1' ? './job-walltime-live.cjs' : process.env.RDT_ADSORPTION_ENERGY_ONLY==='1' ? './adsorption-energy-live.cjs' : process.env.RDT_PHONON_MOVIE_ONLY==='1' ? './phonon-movie-live.cjs' : process.env.RDT_NEXT_MODELING_ONLY==='1' ? './next-modeling/modeling-acceptance-live.cjs' : process.env.RDT_MODELING_ONLY==='1' ? './structure-modeling-live.cjs' : process.env.RDT_UPGRADES_ONLY==='1' ? './upgrades-live.cjs' : process.env.RDT_FLOWS_ONLY ? './workflows-live.cjs':'./research-live.cjs')({fs,path,assert,cdp,click,open,wait,screenshot,button,clickText,set,atomTableTab,setRanges,nav,
                    demo,back,f,sid,refOutcar,outcarStep,testOutcar,cp2k:cp2kFiles[cp2kLog],lammps:lammpsTranscript});
                return;
            }
            await capture('190-local-workspace','191-local-workspace-en','.local-desk');
            await open('reference');
            await wait('subfolder','!!document.querySelector(".local-name[title=\\"SrTiO3.vasp\\"]")');
            await click('.local-trail button');await ready();
            await open('notes.txt');await wait('safe preview','document.querySelector(".local-preview pre")?.textContent==="<b>plain text only</b>"');
            await click('.local-preview button');
            await open('silicon.inp');
            await wait('local CP2K structure','!!document.querySelector(".swb-canvas")');
            await button('生成 CP2K 输入');
            await wait('generated input','!!document.querySelector(".cp2k-builder-preview")?.value.includes("CUTOFF")');
            assert.equal(await cdp.eval('document.querySelector(".cp2k-builder").innerText.includes("导出到远程")'),false);
            await click('.cp2k-compare-input');
            await wait('bound CP2K input differences','!!document.querySelector(".cp2k-diff-row")');
            await capture('192-cp2k-diff','193-cp2k-diff-en','.cp2k-diff');
            await click('.cp2k-diff-filters [data-status=added]');
            assert.equal(await cdp.eval('[...document.querySelectorAll(".cp2k-diff-row")].every(e=>e.dataset.status==="added")'),true);
            await cdp.eval('document.querySelector(".cp2k-diff").close();document.querySelector(".cp2k-builder").close()');
            await back();
            await open('OUTCAR');
            await wait('local VASP records','document.querySelector(".vout-status")?.textContent.includes("已读取")');
            await click('.review-results');await wait('VASP checks','document.querySelector(".result-review")?.textContent.includes("EDIFF")');
            await screenshot('194-vasp-review','.result-review',true);
            await click('.result-review button');await cdp.eval('window.rdtLocale.setLanguage("en")');
            await click('.review-results');await screenshot('195-vasp-review-en','.result-review',true);
            await click('.result-review button');await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');await back();
            // Old snapshots can have valid source bytes but no termination evidence.
            // A poisoned obsolete index must not become the result of an unchanged file.
            const localCache=`(async()=>{const {readIndex,writeIndex}=await import('/structure/range-index-cache.mjs');
                const key=JSON.stringify(['outcar',localState.room.server,'/OUTCAR']);
                const value=await readIndex(key);`;
            await wait('local OUTCAR persisted with current schema',localCache+'return !!value?.outcarIndexRevision;})()');
            await cdp.eval(localCache+'delete value.outcarIndexRevision;value.output.runs[0].failed=true;await writeIndex(key,value);})()');
            await open('OUTCAR');
            await wait('outdated OUTCAR index was rebuilt',localCache+'return !!value?.outcarIndexRevision && !value.output.runs[0].failed;})()');
            await back();
            await open('run-01.out');
            await wait('detect CP2K log','!!document.querySelector(".cp2k-output .review-results:enabled")');
            await click('.review-results');await wait('CP2K checks','document.querySelector(".result-review")?.textContent.includes("SCF")');
            await click('.result-review button');await back();
            await open('log.lammps');await wait('LAMMPS log','!!document.querySelector(".la-plot")');
            await capture('196-lammps-log','197-lammps-log-en','.la-header');
            await fs.writeFile(path.join(demo,'log.lammps'),'Step Temp\n'+
                Array.from({length:22000},(_,i)=>(i+' '+(300+i%20)).padEnd(56)+'\n').join(''));
            await click('[data-la=refresh-log]');
            await wait('large log replaces previous runs','document.querySelector("[data-la=record]")?.max==="22000"');
            await cdp.eval('const recordField=document.querySelector("[data-la=record]");recordField.value=21995;recordField.dispatchEvent(new Event("change"));');
            await click('.la-raw-details summary');
            await wait('raw text from selected page','document.querySelector("[data-la=source-lines]")?.textContent.includes("21996  21994 314")');
            await click('[data-la=reread-log]');
            await wait('force reread','document.querySelector("[data-la=notice]")?.textContent.includes("完整重读")');
            await click('.review-results');await wait('LAMMPS checks','document.querySelector(".result-review")?.textContent.includes("运行状态")');
            await click('.result-review button');
            const sameHead='Step Temp\n0 300\n10 320\nLoop time of 1\nrun 50\nERROR: setup failed\n';
            const changeLog=text=>fs.writeFile(path.join(demo,'log.lammps'),text);
            const setUnits=async()=>{
                await click('[data-la=metadata] > summary');
                await cdp.eval('document.querySelector("[data-la=map-units]").value="metal"');
                await click('[data-la=apply-metadata]');
                await wait('explicit metal units','document.querySelector("[data-la=map-units]")?.value==="metal"');
            };
            await changeLog(sameHead);
            await click('[data-la=refresh-log]');
            await wait('first table remains intact','document.querySelector("[data-la=record]")?.max==="2"');
            await click('.review-results');
            await wait('failure in setup is separate from the preceding complete thermo table',
                'document.querySelector(".result-review [data-status=ok]")?.textContent.includes("本段有结束记录") && document.querySelector(".result-review [data-status=error]")?.textContent.includes("原文行号 6")');
            await click('.result-review button');
            await setUnits();
            await back();await open('log.lammps');
            await wait('verified log reopens with user units','document.querySelector("[data-la=map-units]")?.value==="metal"');
            await changeLog(sameHead.replace('320','321'));
            await click('[data-la=refresh-log]');
            await wait('rewrite invalidates units on refresh','document.querySelector("[data-la=map-units]")?.value==="" && document.querySelector("[data-la=notice]")?.textContent.includes("已重写")');
            await setUnits();await back();
            await changeLog(sameHead.replace('320','322'));await open('log.lammps');
            await wait('rewrite invalidates units on reopen','document.querySelector("[data-la=map-units]")?.value==="" && document.querySelector("[data-la=notice]")?.textContent.includes("已跳过旧设置")');
            await back();
            for (const file of ['XDATCAR','dump.production']) {
                await open(file);await wait('local trajectory '+file,'!!document.querySelector(".swb-canvas")');await back();
            }
            await clickText('.local-toolbar button','关闭工作区');
            await wait('offline workspace closed','!!document.querySelector(".local-intro")');
            assert.deepEqual(f.calls.slice(before).filter(c=>c.args?.server || /^structure/.test(c.action)),[]);
            assert.deepEqual(cdp.errors,[]);
            console.log('Offline browser flow, three result reviews, CP2K comparison and full reread passed.');
        } finally {localExercise=undefined;await fs.rm(folder,{recursive:true,force:true});}
        return;
    }
    if (process.env.RDT_RESPONSIVE_ONLY==='1') {
        const sizes=[[960,700,1],[640,480,1],[480,800,1.25],[720,1280,1],[960,540,1],[1280,720,1.25],
            [1536,864,1.5],[1920,1080,1],[2560,1080,1],[3440,1440,1],[1920,1080,2],[960,700,2]];
        const setViewport=([width,height,deviceScaleFactor])=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
        const measure=(selector,size)=>cdp.eval(`(async()=>{
            window.scrollTo(0,0);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const node=document.querySelector(${q(selector)}), rect=node?.getBoundingClientRect();
            const scrollWidth=document.documentElement.scrollWidth;
            const overflow=scrollWidth>innerWidth+1 ? [...document.querySelectorAll('#app *')].filter(node=>node.clientWidth &&
                node.getBoundingClientRect().right>innerWidth+1).slice(0,15).map(node=>[node.className,node.scrollWidth,node.clientWidth]) : [];
            return {rect:rect?.toJSON(),size:${q(size)},w:innerWidth,h:innerHeight,dpr:devicePixelRatio,
                scrollWidth,overflow,pixels:node?.width,cssWidth:node?.clientWidth,cssHeight:node?.clientHeight};
        })()`);
        async function checkView(label,selector,size,{scene=false,plot=false,fit=false}={}) {
            await setViewport(size);
            if (scene || plot) await wait(label+' canvas updates pixel density',`(()=>{
                const node=document.querySelector(${q(selector)}),w=node.clientWidth,h=node.clientHeight;
                const scale=Math.min(devicePixelRatio,2,${scene?'Math.sqrt(6e6/(w*h))':'2'});
                return w && h && node.width===Math.round(w*scale);
            })()`,5000);
            const dimensions=await measure(selector,size), detail=label+' '+JSON.stringify(dimensions);
            const {rect,w,h,dpr,scrollWidth,pixels,cssWidth,cssHeight}=dimensions;
            assert.equal(scrollWidth<=w+1,true,'no page-wide horizontal overflow: '+detail);
            assert.ok(rect && rect.width>0 && rect.height>0 && rect.left>=-1 && rect.right<=w+1,'view is within the window: '+detail);
            if (plot) assert.ok(rect.top<h,'plot starts on the initial screen: '+detail);
            if (scene) {
                const usable=rect.top<Math.min(h-150,size[1]===700 ? 365 : h);
                const blocks=usable ? '' : await cdp.eval(`Object.fromEntries(['#sidebar','.swb-workspace-top','.swb-header','.swb-summary','.swb-frames',
                    '.swb-feature-nav','.swb-warnings','.swb-view-controls','.swb-camera-controls','.swb-display-controls','.swb-legend'].map(selector=>{
                    const box=document.querySelector(selector).getBoundingClientRect();return [selector,[Math.round(box.top),Math.round(box.height)]];}))`);
                assert.ok(usable,'usable initial canvas: '+detail+' '+JSON.stringify(blocks));
                if (fit) assert.ok(rect.bottom<=h+1,'canvas fits below the controls: '+detail);
                const scale=Math.min(dpr,2,Math.sqrt(6e6/(cssWidth*cssHeight)));
                assert.equal(pixels,Math.round(cssWidth*scale),'canvas uses the physical pixel scale: '+detail);
            }
        }
        await wait('responsive fixture homepage','!!document.querySelector("#downloadsHome")');
        f.files.set(outcarPath,testOutcar);f.files.set(cp2kLog,cp2kFiles[cp2kLog]);f.files.set(lammpsLog,lammpsTranscript);
        for (const [name,value] of Object.entries(electronicFiles)) f.files.set(name,value);
        await nav('文件');await wait('fixture connection','!!document.querySelector("#serverChoices button")');
        await click('#serverChoices button');await listing();await openSource();await frame(1,4);
        for (const [language,detached] of [['zh-CN',false],['en',false],['zh-CN',true],['en',true]]) {
            await cdp.eval(`document.body.classList.toggle('rdt-structure-window',${detached});window.rdtLocale.setLanguage(${q(language)});`);
            for (const size of sizes) await checkView('structure '+language+(detached?' detached':''),'.swb-view > canvas',size,
                {scene:true,fit:size[1]>=700});
            await setViewport([960,700,1]);
            await wait('960 × 700 shows canvas and all tool tabs together',visibleWorkbenchTools,4000);
            if (!detached) {
                await screenshot(language==='en' ? '175-compact-workbench-en' : '174-compact-workbench-zh');
            }
        }
        await cdp.eval('document.body.classList.remove("rdt-structure-window");window.rdtLocale.setLanguage("zh-CN")');
        await frame(1,4);
        await setViewport([480,800,1.25]);
        await wait('narrow workbench has an entry above the scene',`(() => {
            const jump=document.querySelector('.swb-find-tools');
            return jump?.getClientRects().length && jump.getBoundingClientRect().bottom<document.querySelector('.swb-canvas').getBoundingClientRect().top;
        })()`);
        await click('.swb-find-tools');
        await wait('tool tabs are reachable in the stacked layout',`(() => {
            const tabs=document.querySelector('.swb-inspector-shell [role=tablist]');
            return tabs.getBoundingClientRect().bottom<innerHeight && tabs.contains(document.activeElement);
        })()`);
        await clickText('.swb-inspector-shell [role=tab]','分析');
        await click('.swb-back-to-view');
        await wait('return to the canvas restores focus to its tool entry',
            'document.activeElement.matches(".swb-find-tools") && document.querySelector(".swb-canvas").getBoundingClientRect().top<innerHeight');
        await setViewport([960,700,1]);
        await wait('the same selected tool is visible after widening',visibleWorkbenchTools);
        assert.equal(await cdp.eval('document.querySelector(".swb-inspector-shell [aria-selected=true]").textContent'),'分析');
        await button('收起画布工具');await checkView('collapsed structure tools','.swb-view > canvas',[960,540,1],{scene:true,fit:true});
        await button('展开画布工具');
        await button('会话管理');
        for (const size of sizes) await checkView('workbench session dialog','.swb-session-dialog[open]',size);
        await button('关闭会话管理');await button('关闭工作台');
        for (const [label,selector] of [['概览','#homeSections'],['文件','#fileList'],['本地','.local-space'],['作业','#jobsResult'],
            ['终端','#termHolder'],['传输','#trBody'],['设置','#settingsServers']]) {
            await nav(label);
            if (label==='作业') await click('#loadJobs');
            await wait('navigation '+label,`document.querySelector(${q(selector)})?.getBoundingClientRect().height>0`);
            for (const size of sizes) await checkView(label,selector,size);
        }
        await cdp.eval(`(()=>{
            const scale=document.querySelector('#uiScale');scale.value='85';scale.dispatchEvent(new Event('change'));
        })()`);
        await wait('manual interface scale is saved','window.fixture.uiScale===85 && localStorage.getItem("rdt.uiScale")==="85"');
        await nav('概览');await nav('设置');
        assert.equal(await cdp.eval('document.querySelector("#uiScale").value'),'85');
        await cdp.eval(`(()=>{
            document.querySelector('#uiScale').value='100';document.querySelector('#uiScale').dispatchEvent(new Event('change'));
        })()`);
        await wait('default interface scale is restored','window.fixture.uiScale===100 && localStorage.getItem("rdt.uiScale")==="100"');
        await setViewport([960,700,1]);
        await screenshot('176-interface-scale-zh','.rdt-ui-scale');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('the interface scale control is translated','document.querySelector("label[for=uiScale]")?.textContent==="Interface scale"');
        await screenshot('177-interface-scale-en','.rdt-ui-scale');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        for (const [label,open,target,selector] of [
            ['VASP','openVaspOutput',outcarPath,'.vout-chart > .vout-plot'],
            ['CP2K','openCp2kOutput',cp2kLog,'.cp2k-output .vout-chart > .vout-plot'],
            ['LAMMPS','openLammpsAnalysis',lammpsLog,'.la-plot'],
            ['Electronic structure','openElectronic',root+'/DOSCAR','.electronic-preview']]) {
            await setViewport([1280,800,1]);
            await cdp.eval(`${open}(${q(sid)},${q(target)})`);
            await wait(label+' loads its plot',`document.querySelector(${q(selector)})?.getBoundingClientRect().height>0`);
            for (const detached of [false,true]) {
                await cdp.eval(`document.body.classList.toggle('rdt-structure-window',${detached})`);
                for (const size of sizes) await checkView(label+(detached?' detached':''),selector,size,{plot:label!=='Electronic structure'});
            }
            await cdp.eval('document.body.classList.remove("rdt-structure-window")');
        }
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        assert.deepEqual(f.unexpected,[]);
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS responsive renderers across '+sizes.length+' window sizes and display scales, seven desktop pages, and detached scientific views');
        return;
    }

    if (process.env.RDT_OVERVIEW_REMOVE_ONLY==='1') {
        const recent=[{server:sid,path:root,dir:true},{server:sid,path:source,dir:false}];
        const downloads=[{id:'download-1',server:sid,path:'C:/Demo downloads/structure.xyz',remote:root+'/structure.xyz',time:1700000000000},
            {id:'download-2',server:sid,path:'C:/Demo downloads/energy.dat',remote:root+'/energy.dat',time:1699999900000}];
        f.state.recent=recent;
        f.transfer.downloadHistory=downloads;
        const initialize=async()=>{
            await wait('overview is visible','Boolean(document.querySelector("#downloadsHome"))');
            await cdp.eval(`db.recent=${q(recent)};renderRecentHome();`);
            await cdp.eval('refreshTransferHistory()');
            await wait('download history is refreshed','!historyRefreshRunning');
        };
        await initialize();
        await cdp.eval(`(async()=>{
            const {rememberCase}=await import('/structure/case-overview.mjs');
            rememberCase(localStorage,${q(sid)},${q(root)},{pinned:true,lastPath:${q(source)},summary:'Demo analysis'});
            rememberCase(localStorage,${q(sid)},${q(refFolder)});
            await renderCasePins();
        })()`);
        const groups=['casePins','recent','downloadsHome'];
        const counts=()=>cdp.eval(`${q(groups)}.map(group=>document.querySelectorAll('#'+group+' .rdt-overview-remove').length)`);
        assert.deepEqual(await counts(),[2,2,2]);
        assert.match(await cdp.eval('document.title'),/^MatHPC Workbench/);
        assert.match(await cdp.eval('document.querySelector("#sidebar .brand").textContent'),/MatHPC Workbench.*SSH · 结构 · 作业 · 分析/);
        await screenshot('168-overview-entry-removal','#homeSections',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('overview removal is translated',
            'document.querySelector(".rdt-overview-remove").getAttribute("aria-label")==="Remove this entry from Overview" && document.querySelector("#sidebar .brand").textContent.includes("SSH · Structures · Jobs · Analysis")');
        await screenshot('169-overview-entry-removal-en','#homeSections',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        const before=await cdp.eval('JSON.stringify([db.recent,db.downloadHistory,localStorage.getItem("rdt.cases.v1")])');
        const requestCount=f.calls.length;
        for (const group of groups) await click('#'+group+' .rdt-overview-remove');
        await wait('overview entries are dismissed',`${q(groups)}.every(group=>document.querySelectorAll('#'+group+' .rdt-overview-remove').length===1)`);
        assert.equal(await cdp.eval('JSON.stringify([db.recent,db.downloadHistory,localStorage.getItem("rdt.cases.v1")])'),before);
        assert.deepEqual(f.calls.slice(requestCount),[],'removing overview records uses no backend operations');

        await nav('传输');await click('[data-ttab="download"]');
        await wait('transfer history keeps the dismissed download','document.querySelector("#trList").textContent.includes("structure.xyz")');
        await nav('概览');await wait('case cards restored','Boolean(document.querySelector("#casePins article"))');
        assert.deepEqual(await counts(),[1,1,1]);
        await cdp.send('Page.reload');
        await wait('renderer restarted','document.querySelector("#downloadsHome") && db.recent.length===2');
        await initialize();
        assert.deepEqual(await counts(),[1,1,1],'dismissals survive a page reload');

        f.transfer.downloadHistory=[{...downloads[0],id:'download-1',time:1700000100000},...downloads];
        await cdp.eval('refreshTransferHistory()');
        assert.deepEqual(await counts(),[1,1,2],'a new download to the same path stays visible after a legacy transfer ID is reused');
        const oldDismissal=JSON.stringify([JSON.stringify(['id','download-1'])]);
        await cdp.eval(`localStorage.setItem('rdt.overview.hidden.v1:downloads',${q(oldDismissal)});renderRecentDownloads();`);
        assert.deepEqual(await counts(),[1,1,2],'an old ID-only dismissal is migrated to one record');
        assert.deepEqual(await cdp.eval('JSON.parse(localStorage.getItem("rdt.overview.hidden.v1:downloads")).map(key=>JSON.parse(key))'),
            [['legacy','download-1',sid,downloads[0].path,downloads[0].remote,1700000100000]]);
        await cdp.eval(`loadDir(${q(sid)},${q(root)})`);
        await nav('概览');
        await wait('opening the directory brings back its overview entry','document.querySelectorAll("#recent .rdt-overview-remove").length===2');
        await cdp.eval(`openCase(${q(sid)},${q(root)})`);
        await nav('概览');
        await wait('reopening a case brings back its pin and state',
            'document.querySelector("#casePins article")?.innerText.includes("Demo analysis") && !!document.querySelector("#casePins button .rdt-symbol[data-glyph=pin]")');
        assert.deepEqual(await counts(),[2,2,2]);
        const longName='vasp-slab-vacuum-and-k-point-convergence-series-'.repeat(6);
        await cdp.eval(`(() => {
            const rows=Array.from({length:5},(_,i)=>({server:${q(sid)},path:'/fixture/'+i+'/'+${q(longName)},
                name:${q(longName)}+i,id:String(17012+i),note:${q(longName)}.repeat(2),logs:JSON.stringify(['OUTCAR','OSZICAR','vasp.log'])}));
            db.watched=rows;db.favorites=rows;db.recent=rows;
            renderWatchedHome();renderFavoritesHome();renderRecentHome();
        })()`);
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:1450,height:760,deviceScaleFactor:1,mobile:false});
        const bounds=()=>cdp.eval(`[...document.querySelectorAll('#homeSections .rdt-home-group')].map(node=>{
            const rect=node.getBoundingClientRect();
            const list=node.querySelector('.rdt-home-group-items');
            return {height:rect.height,y:rect.y,visible:[...list.children].filter(item=>item.getClientRects().length).length};
        })`);
        const compact=await bounds();
        assert.ok(compact.every(card=>card.height<=170),JSON.stringify(compact));
        assert.ok(compact.slice(0,3).every(card=>card.y===compact[0].y && card.height===compact[0].height));
        assert.ok(compact.slice(3).every(card=>card.y===compact[3].y && card.height===compact[3].height));
        assert.equal(compact[1].visible,2);assert.equal(compact[2].visible,2);assert.equal(compact[3].visible,2);
        const favoritesToggle='[data-home-group=favorites]';
        await click(favoritesToggle);
        assert.equal((await bounds())[2].visible,5);
        assert.ok(await cdp.eval('document.querySelector("#favorites").scrollHeight>document.querySelector("#favorites").clientHeight && document.querySelector("#favorites button.small").getClientRects().length>0'));
        await click(favoritesToggle);
        assert.deepEqual(await bounds(),compact);
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await screenshot('172-overview-compact','#homeSections',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English recent entries','document.querySelector("#home-title-recent").textContent==="Recent activity"');
        await screenshot('173-overview-compact-en','#homeSections',true);
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        console.log('PASS overview row removal, reload, source and history preservation, new access, and English UI');
        return;
    }

    if (process.env.RDT_BOUNDARY_REPAIR_ONLY==='1') {
        await wait('fixture home','!!document.querySelector("#downloadsHome")');
        const synthetic=['Boundary test','1','8 0 0','0 8 0','0 0 8','N','2','Cartesian','.5 4 4','7.1 4 4'].join('\n');
        const open=async text=>{
            await cdp.eval(`(async()=>{
                const {mountWorkbench}=await import('/structure/workbench.mjs');
                const {parseVasp}=await import('/structure/vasp.mjs');
                window.stopBoundaryFixture?.();
                const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
                const frame=parseVasp(${q(text)}).getFrame(0);
                window.boundaryTestFrame=frame;
                const worker=structureWorker();
                const stop=mountWorkbench(host,{path:'boundary-test.vasp',sessionKey:'boundary-repair',
                    source:{format:'poscar',count:1,getFrame:()=>frame,
                        identifySymmetry:(frame,tolerance)=>worker.request('symmetry',{frame,tolerance})},onClose(){}});
                window.stopBoundaryFixture=()=>{stop();worker.stop();};
            })()`);
            await wait('structure frame rendered','!!document.querySelector(".swb-frame-label")?.textContent.includes("个原子")');
            await set('投影','orthographic');await set('从哪边看','2');await cdp.eval('document.querySelector("[data-apply-view]").click()');
            await clickText('.swb summary','周期镜像与超胞');
        };
        const pick=async(index,shift,other=-1)=>{
            await button('保存会话'); await canvasImage();
            const point=await cdp.eval(`(()=>{
                const canvas=document.querySelector('.swb-canvas');
                canvas.scrollIntoView({block:'center'});
                const camera=JSON.parse(localStorage.getItem('rdt.structure.session.v1:boundary-repair')).camera;
                const {atoms,cell}=boundaryTestFrame;
                const position=atoms[${index}].position.map((n,i)=> {
                    const shifted=n+${q(shift)}.reduce((sum,s,j)=>sum+s*cell[j][i],0);
                    return ${other}>=0 ? (shifted+atoms[${other}].position[i])/2 : shifted;
                });
                const rel=position.map((n,i)=>(n-camera.center[i])/camera.extent);
                const [x,y]=camera.orientation.map(row=>row.reduce((sum,n,i)=>sum+n*rel[i],0));
                const rect=canvas.getBoundingClientRect(),scale=Math.min(rect.width,rect.height)*.36*camera.zoom;
                return {x:rect.left+rect.width/2+camera.panX+scale*x,y:rect.top+rect.height/2+camera.panY-scale*y};
            })()`);
            await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...point});
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...point});
            return cdp.eval('document.querySelector(".swb-selection-status").innerText');
        };
        const edge=()=>cdp.eval(field('补全边缘原子和键')+'.click()');
        const thresholds=async(a,b,c)=>{
            for(const [axis,value] of [['a',a],['b',b],['c',c]]) await set(`${axis} 轴阈值`,value);
            await button('应用边缘阈值');
        };
        const selectEquivalents=async()=>{
            await clickText('.swb [role=tab]','分析');
            await clickText('.swb summary','空间群与标准晶胞');await button('识别空间群');
            await wait('symmetry results open','Boolean(document.querySelector(".swb-standard-dialog[open]"))');
            await cdp.eval('document.querySelector(".swb-standard-dialog[open]").close()');
            await atomTableTab();await button('选中对称等价原子');
            return cdp.eval('document.querySelector(".swb-status").textContent');
        };
        const left=[-1,0,0],right=[1,0,0];
        await open(synthetic);
        assert.match(await pick(1,left),/ID 2.*\[-1, 0, 0\]/);
        await clickText('.swb summary','测量');
        await set('测量方式',2);
        await pick(0,[0,0,0]);
        await pick(1,left);
        const measured=()=>cdp.eval('document.querySelector(".swb-measure-overlay").textContent');
        assert.match(await measured(),/#1 → #2 \[-1, 0, 0\].*1\.4 Å/);
        await edge();await thresholds(0,0,0);
        assert.match(await measured(),/已选择 1 \/ 2/,'threshold changes drop vanished measurement points');
        await set('测量方式',0);
        assert.doesNotMatch(await pick(1,left),/晶胞外原子/);
        assert.doesNotMatch(await pick(1,left,0),/1\.4 Å/,'the corresponding bond is gone too');
        await set('阈值坐标','cartesian');
        await thresholds(.92,0,0);
        assert.match(await pick(0,right),/ID 1.*\[1, 0, 0\]/);
        await button('保留选中的晶胞外对象');
        assert.match(await pick(1,left),/ID 2.*\[-1, 0, 0\]/);
        await button('保留选中的晶胞外对象');
        await thresholds(0,0,0);
        await set('晶胞外对象','kept');
        assert.match(await pick(0,right,1),/1\.4 Å/,'the translated bond reconnects to the retained source endpoint');
        assert.match(await pick(1,left,0),/1\.4 Å/,'the primary bond reconnects to the retained target endpoint');
        await button('隐藏选中的晶胞外对象');
        assert.doesNotMatch(await pick(1,left,0),/1\.4 Å/,'explicit bond hiding takes precedence');
        assert.match(await pick(0,right),/ID 1/);
        assert.match(await selectEquivalents(),/已选 4 个原子/);
        await screenshot('164-boundary-kept-bonds','.swb-atom-table',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English symmetry button and count',
            'document.querySelector(".swb-atom-table").innerText.includes("Select symmetry equivalents") && document.querySelector(".swb-status").textContent==="Selected atoms: 4"');
        await screenshot('165-boundary-kept-bonds-en','.swb-atom-table',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        if (process.env.RDT_LOCAL_PERIODIC_FILE) {
            await open(await fs.readFile(process.env.RDT_LOCAL_PERIODIC_FILE,'utf8'));
            const alongB=[0,1,0];
            assert.match(await pick(6,alongB),/ID 7.*\[0, 1, 0\]/);
            await edge();await thresholds(0,0,0);
            assert.doesNotMatch(await pick(6,alongB),/晶胞外原子/);
            assert.doesNotMatch(await pick(6,alongB,1),/· 镜像/);
            await thresholds(0,.1,0);
            assert.match(await pick(6,alongB),/ID 7.*\[0, 1, 0\]/);
            assert.match(await selectEquivalents(),/已选 (1[0-9]|[2-9][0-9]) 个原子/);
            console.log('PASS local cg-N structure: zero threshold, restored b image and symmetry selection');
        }
        await open(synthetic.replace('.5 4 4','8.5 4 4'));
        await edge();await thresholds(0,0,0);
        assert.match(await pick(0,[0,0,0]),/分数坐标 \(1\.0625, 0\.5, 0\.5\)/,
            'an input atom beyond the cell face stays present and reports its actual coordinates');
        await open(['Layer test','1','8 0 0','0 8 0','0 0 8','O H','2 1','Cartesian','5.2 4 4','.3 4 4','6.2 4 4'].join('\n'));
        await clickText('.swb [role=tab]','分析');
        await clickText('.swb summary','晶面与晶层');
        await set('k',0);await set('晶面位置 t',.85);
        await set('法向距离下限',-1.7);await set('法向距离上限',1.7);
        await button('计算晶面与晶层');await set('晶层显示','only');
        await clickText('.swb summary','氢键分析');
        const noHydrogenLine=await canvasImage();
        await cdp.eval(field('显示氢键虚线')+'.click()');
        assert.notEqual(await canvasImage(),noHydrogenLine,'a translated acceptor within the actual visible layer is shown');
        await clickText('.swb [role=tab]','显示');
        await edge();await thresholds(0,0,0);
        assert.equal(await canvasImage(),noHydrogenLine,'edge thresholds also suppress the automatic hydrogen-bond endpoint');
        await cdp.eval('stopBoundaryFixture()');
        assert.deepEqual(cdp.errors,[]);
        console.log('PASS boundary thresholds, kept bonds in both directions, explicit hide and symmetry images');
        return;
    }

    if (process.env.RDT_FIXED_LAYER_ONLY==='1') {
        await wait('fixture home','!!document.querySelector("#downloadsHome")');
        await cdp.eval(`(async()=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const {computePaths}=await import('/structure/particle-analysis.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const frame={cell:[[9,0,0],[0,9,0],[0,0,9]],origin:[0,0,0],pbc:[true,false,true],units:'angstrom',explicitIds:true,
                atoms:[
                    {id:1,element:'O',position:[1.2,1.8,4.2],movable:[true,true,true]},
                    {id:2,element:'O',position:[8.65,1.8,4.2],movable:[false,false,false]},
                    {id:3,element:'O',position:[5.1,1.8,4.2],movable:[false,true,false]},
                    {id:4,element:'Si',position:[1.6,4.5,2.8],movable:[true,true,true]},
                    {id:5,element:'Si',position:[4.5,4.5,2.8],movable:[true,true,true]},
                    {id:6,element:'Si',position:[7.4,4.5,2.8],movable:[true,true,true]}]};
            window.fixedDemo={frame,images:[],exports:[]};
            const makeSource=count=>{
                const source={format:'extxyz',count,trajectory:count>1,getFrame:async i=>({...frame,step:i})};
                source.computePaths=(settings,progress)=>computePaths(source,settings,{progress});
                return source;
            };
            window.openFixedFixture=count=>window.stopFixedFixture=mountWorkbench(host,{path:'fixed-layer-demo.vasp',
                sessionKey:'fixed-layer-test',source:makeSource(count),onClose(){},
                onExport:result=>fixedDemo.exports.push(result.text),onExportImage:result=>fixedDemo.images.push(result.blob)});
            openFixedFixture(2);
        })()`);
        await wait('fixed demo opens','document.querySelector(".swb-frame-label").textContent.includes("6 个原子")');
        await clickText('.swb summary','原子与键外观');
        await clickText('.swb summary','原子约束外观');
        assert.ok(await cdp.eval(field('显示约束圈')+'.checked'));
        await set('约束圈颜色','#9749ef');
        await set('约束圈线宽 (px)',3.5);
        assert.equal(await cdp.eval('document.querySelector(".swb-fixed-dot").style.borderColor'),'rgb(151, 73, 239)');
        await cdp.eval(`${field('显示约束圈')}.click()`);
        assert.ok(await cdp.eval('document.querySelector(".swb-fixed-key").hidden'));
        await cdp.eval(`${field('显示约束圈')}.click()`);
        await clickText('.swb summary','固定原子浸没');
        const dry=await canvasImage();
        await cdp.eval(`${field('启用固定层浸没')}.click()`);
        assert.equal((await canvasImage())===dry,false);
        const height=async()=>Number((await cdp.eval('document.querySelector(".swb-fixed-layer-status").textContent')).match(/b = ([\d.]+)%/)[1]);
        assert.ok(await height()>20);
        assert.equal(await cdp.eval(field('液面位置 (%)')+'===undefined'),true);
        await button('撤销');assert.equal(await cdp.eval(field('启用固定层浸没')+'.checked'),false);
        await button('重做');assert.equal(await cdp.eval(field('启用固定层浸没')+'.checked'),true);
        const turquoise=await canvasImage();
        await set('浸没配色','amber');
        assert.equal(await cdp.eval(field('液体颜色')+'.value'),'#c58635');
        assert.equal(await cdp.eval(field('浸没原子颜色')+'.value'),'#ffce70');
        assert.equal((await canvasImage())===turquoise,false);
        await set('液体颜色','#30b2a8');
        assert.equal(await cdp.eval(field('浸没配色')+'.value'),'custom');
        assert.equal(await cdp.eval(field('浸没原子颜色')+'.value'),'#ffce70');
        await set('浸没配色','water');
        assert.equal(await cdp.eval(field('为部分固定原子着色')+'.checked'),false);
        const fullOnly=await canvasImage();
        await cdp.eval(`${field('为部分固定原子着色')}.click()`);
        assert.equal((await canvasImage())===fullOnly,false);
        await cdp.eval(`${field('为部分固定原子着色')}.click()`);
        assert.equal(await cdp.eval(field('键同步浸没')+'.checked'),false);
        const untintedBond=await canvasImage();
        await cdp.eval(field('键同步浸没')+'.click()');
        assert.notEqual(await canvasImage(),untintedBond);
        await button('撤销');
        assert.equal(await canvasImage(),untintedBond);
        await button('重做');
        assert.ok(await cdp.eval(field('键同步浸没')+'.checked'));
        await cdp.eval(`window.fixture.originalPutImageData=CanvasRenderingContext2D.prototype.putImageData;
            CanvasRenderingContext2D.prototype.putImageData=function(image,...rest){
                if(image.width>300 && image.height>200) throw Error('Use the canvas fallback for this test');
                return window.fixture.originalPutImageData.call(this,image,...rest);
            };true`);
        try {
            await cdp.eval(field('键同步浸没')+'.click()');
            const fallbackDry=await canvasImage();
            await cdp.eval(field('键同步浸没')+'.click()');
            assert.notEqual(await canvasImage(),fallbackDry);
        } finally {
            await cdp.eval('CanvasRenderingContext2D.prototype.putImageData=window.fixture.originalPutImageData; delete window.fixture.originalPutImageData');
        }
        await button('保存会话');
        assert.ok(await cdp.eval('JSON.parse(localStorage.getItem("rdt.structure.session.v1:fixed-layer-test")).appearance.fixedLayer.includeBonds'));
        await screenshot('160-constraint-appearance','.swb-fixed-layer-status',true);
        await screenshot('166-immersed-bonds','.swb-fixed-layer-status',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('fixed-layer status is English','document.querySelector(".swb-appearance").innerText.includes("Automatic liquid surface · b =")');
        assert.ok(await cdp.eval(field('Tint immersed bonds')+'.checked'));
        await screenshot('161-constraint-appearance-en','.swb-fixed-layer-status',true);
        await screenshot('167-immersed-bonds-en','.swb-fixed-layer-status',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await atomTableTab();
        await click('[data-atom-check="1"]');
        await button('选中同源原子');
        assert.match(await cdp.eval('document.querySelector(".swb-status").textContent'),/已选 1 个原子/);
        assert.deepEqual(await cdp.eval('[...document.querySelectorAll(".swb-atom-table [data-atom-check]:checked")].map(n=>n.dataset.atomCheck)'),['1']);
        assert.match(await cdp.eval('document.querySelector(".swb-frame-label").textContent'),/6 个原子/);
        await button('全不选');
        await set('投影','orthographic');
        await button('保存会话');
        const mirror=await cdp.eval(`(() => {
            const canvas=document.querySelector('.swb-canvas');
            canvas.scrollIntoView({block:'center'});
            const {center,extent,zoom,panX,panY,orientation}=JSON.parse(localStorage.getItem('rdt.structure.session.v1:fixed-layer-test')).camera;
            const relative=fixedDemo.frame.atoms[1].position.map((v,i)=>(v-(i===0 ? 9 : 0)-center[i])/extent);
            const [x,y]=orientation.map(row=>row.reduce((sum,v,i)=>sum+v*relative[i],0));
            const scale=Math.min(canvas.clientWidth,canvas.clientHeight)*.36*zoom, rect=canvas.getBoundingClientRect();
            return {x:rect.left+canvas.clientWidth/2+panX+x*scale,y:rect.top+canvas.clientHeight/2+panY-y*scale};
        })()`);
        await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...mirror});
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...mirror});
        await wait('implicit periodic occurrence can be picked','document.querySelector(".swb-selection-status").textContent.includes("晶胞外原子")');
        await openAtomCriteria();
        assert.match(await cdp.eval('document.querySelector(".swb-particle-selection").innerText'),/当前帧匹配 1 个原子/);
        await button('清空当前选择');
        assert.match(await cdp.eval('document.querySelector(".swb-particle-selection").innerText'),/当前选择集为空/);
        await button('撤销');
        await wait('undo restores one outside-cell site','document.querySelector(".swb-selection-status").textContent.includes("晶胞外原子")');
        await screenshot('162-selection-periodic-copies','.swb-particle-selection [role=status]',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English selection status and mirror label',
            'document.querySelector(".swb-particle-selection").innerText.includes("Matches on this frame: 1 · Sites in set: 1") && document.querySelector(".swb-selection-status").textContent.includes("Outside-cell atom")');
        await screenshot('163-selection-periodic-copies-en','.swb-particle-selection [role=status]',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await atomTableTab();await button('全不选');

        await clickText('.swb [role=tab]','分析');
        const categoryNames=()=>cdp.eval('[...document.querySelectorAll(".swb-analysis-category > h3")].map(x=>x.textContent)');
        assert.equal((await categoryNames()).length,4);
        if (await cdp.eval('!!document.querySelector(".swb-analysis-back").offsetWidth')) await click('.swb-analysis-back');
        await click('.swb-section-choice[data-section=motion]');
        assert.ok(await cdp.eval('document.querySelector(".swb-analysis-links [data-work-tool=paths]").offsetWidth>0'));
        await click('.swb-analysis-links [data-work-tool=paths]');
        assert.match(await cdp.eval('document.querySelector(".swb-trajectory-paths").innerText'),/先在画布或原子表选中/);
        await click('.swb-analysis-back');
        await screenshot('158-analysis-navigation','.swb-analysis-overview',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('analysis categories are English','document.querySelector(".swb-analysis-overview").innerText.includes("Choose analysis by purpose")');
        await screenshot('159-analysis-navigation-en','.swb-analysis-overview',true);
        await cdp.eval('document.querySelector(".swb-feature-guide").open=true');
        await set('Search function','diffusion');
        await wait('English guide finds diffusion','[...document.querySelectorAll(".swb-feature-entry:not([hidden])")].some(x=>x.textContent.includes("MSD"))');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await clickText('.swb [role=tab]','导出');
        await clickText('.swb summary','导出结构图片');
        await set('图片分辨率',1);
        await cdp.eval(`${field('透明背景')}.click()`);
        await button('保存图片');
        await wait('transparent wet image written','window.fixedDemo.images.length===1');
        await clickText('.swb [role=tab]','显示');
        await cdp.eval(field('键同步浸没')+'.click()');
        await clickText('.swb [role=tab]','导出');
        await button('保存图片');
        await wait('the second image uses the bond toggle','window.fixedDemo.images.length===2');
        const capture=await cdp.eval(`(async()=>{
            const summaries=[];
            for (const file of window.fixedDemo.images) {
                const bitmap=await createImageBitmap(file);
                const ctx=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d');
                ctx.drawImage(bitmap,0,0);
                const pixels=ctx.getImageData(0,0,bitmap.width,bitmap.height).data;
                let hash=0;
                for (let i=0;i<pixels.length;i+=4) hash=(Math.imul(hash,31)+pixels[i]+17*pixels[i+3])|0;
                summaries.push({corner:pixels[3],hash});
                bitmap.close();
            }
            return summaries;
        })()`);
        assert.deepEqual(capture.map(item=>item.corner),[0,0]);
        assert.notEqual(capture[0].hash,capture[1].hash);
        await set('格式','extxyz');
        await button('导出');
        const out=await cdp.eval('window.fixedDemo.exports.at(-1)');
        assert.match(out,/^6\n/);
        assert.doesNotMatch(out,/immersion|液面/);
        await cdp.eval('stopFixedFixture();openFixedFixture(1)');
        await wait('fixed demo static opens','document.querySelector(".swb-frame-label")?.textContent.includes("6 个原子")');
        await clickText('.swb [role=tab]','分析');
        assert.match(await cdp.eval('document.querySelector(".swb-analysis-overview").innerText'),/显示单帧结构/);
        const motion='document.querySelector(".swb-section-choice[data-section=motion]")';
        assert.ok(await cdp.eval(motion+'.disabled'));
        assert.match(await cdp.eval(motion+'.title'),/打开多帧轨迹/);
        await cdp.eval('stopFixedFixture()');
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        console.log('PASS fixed-layer rendering, undo, original structure export, bilingual analysis categories and guide search');
        return;
    }

    if (process.env.RDT_PERIODIC_ONLY==='1') {
        await wait('fixture home','!!document.querySelector("#downloadsHome")');
        await cdp.eval(`(async()=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const frame={cell:[[10,0,0],[0,10,0],[0,0,10]],origin:[0,0,0],pbc:[true,true,true],units:'angstrom',
                atoms:[{id:1,element:'Si',position:[0,0,0]},{id:2,element:'Si',position:[1,0,0]},{id:3,element:'O',position:[5,5,5]}]};
            window.periodicFixture={frame,exports:[],images:[]};
            window.openPeriodicFixture=()=>window.stopPeriodicFixture=mountWorkbench(host,{path:'boundary.vasp',sessionKey:'periodic-boundary-fixture',
                source:{format:'poscar',count:1,getFrame:async()=>frame},
                onExport:result=>window.periodicFixture.exports.push(result.text),
                onExportImage:result=>window.periodicFixture.images.push(result.blob),onClose(){}});
            openPeriodicFixture();
        })()`);
        await wait('fixture structure visible','document.querySelector(".swb-frame-label")?.textContent.includes("3 个原子")');
        await clickText('.swb summary','周期镜像与超胞');
        const shownRange=()=>cdp.eval('document.querySelector(".swb-periodic .swb-hint[role=status]:not([hidden])")?.textContent');
        const counts=()=>cdp.eval('document.querySelector(".swb-boundary-form [role=status]:not([hidden])")?.textContent');
        const changeRange=(start,end)=>setRanges([[start,end],[0,1],[0,1]]);
        const atomCount=()=>cdp.eval('document.querySelector(".swb-frame-label").textContent');
        const lines=()=>cdp.eval('window.periodicFixture.exports.at(-1)?.trim().split("\\n")');
        const source=await cdp.eval('JSON.stringify(window.periodicFixture.frame)');
        const exported=async(count)=>{
            await clickText('.swb [role=tab]','导出');
            await set('格式','extxyz');
            await button('导出');
            const result=await lines();
            assert.equal(Number(result[0]),count);
            return result;
        };
        await changeRange(-1,3);
        assert.match(await shownRange(),/4 × 1 × 1.*12 个结构原子/);
        await set('显示模式','atoms');await button('＋');
        await button('保存会话');
        const readCamera=()=>cdp.eval('JSON.parse(localStorage.getItem("rdt.structure.session.v1:periodic-boundary-fixture")).camera');
        const beforeSurrounding=await readCamera();
        await button('显示周围一圈');
        assert.equal(await cdp.eval(field('显示模式')+'.value'),'atoms');
        assert.equal(await cdp.eval('document.querySelector(".swb-periodic-range button").getAttribute("aria-pressed")'),'true');
        await button('保存会话');assert.deepEqual(await readCamera(),beforeSurrounding);
        await button('显示周围一圈');
        assert.equal(await cdp.eval('document.querySelector(".swb-periodic-range button").getAttribute("aria-pressed")'),'false');
        await set('显示模式','ball-stick');
        const before=await canvasImage();
        await cdp.eval(`${field('补全边缘原子和键')}.click()`);
        assert.notEqual(await canvasImage(),before);
        assert.match(await counts(),/28 个原子/);
        await set('a 轴阈值',.1);await button('应用边缘阈值');
        assert.match(await counts(),/32 个原子/);
        await set('阈值坐标','cartesian');await set('a 轴阈值',1);await button('应用边缘阈值');
        assert.match(await counts(),/32 个原子/);
        await set('a 轴阈值',.99);await button('应用边缘阈值');
        assert.match(await counts(),/28 个原子/);
        await button('撤销');
        assert.equal(await cdp.eval(`${field('a 轴阈值')}.value`),'1');
        await set('晶胞外对象','kept');assert.match(await counts(),/补全暂停/);
        await set('晶胞外对象','normal');assert.match(await counts(),/32 个原子/);
        await set('晶胞外原子样式','translucent');
        await screenshot('128-periodic-range','.swb-periodic',true);
        if (screenshotDir) {
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('boundary controls translate',`${field('Threshold units')}.value==="cartesian"`);
            await screenshot('129-periodic-range-en','.swb-periodic',true);
            await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        }
        await clickText('.swb summary','晶胞线框');
        await set('原胞线条颜色','#e7bc60');await set('子胞线条颜色','#49b9a8');
        await set('原胞线型','dot');await set('子胞线型','solid');
        const subcells=await canvasImage();
        await cdp.eval(`${field('显示内部子胞分界')}.click()`);
        assert.notEqual(await canvasImage(),subcells,'outer frame changes the render');
        assert.match(await atomCount(),/12 个原子/);
        await screenshot('132-cell-frame','.swb-cell-style',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('cell controls translate',`!!${field('Show internal subcell divisions')}`);
        await screenshot('133-cell-frame-en','.swb-cell-style',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        assert.match((await exported(12))[1],/Lattice="40(?:\.0+)? /);
        await atomTableTab();
        assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tbody tr").length'),12);
        await click('.swb-atom-table [data-atom-check="0"]');await button('选中同源原子');
        assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table input[data-atom-check]:checked").length'),4);
        await button('全不选');
        await click('.swb-atom-table [data-atom-check="0"]');
        await set('按子胞筛选','1,0,0');
        await button('全选');
        await button('隐藏选中原子 (3)');
        assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tr[data-hidden=true]").length'),3);
        await set('按原子状态筛选','hidden');await button('全选');await button('还原选中原子 (3)');
        await set('按原子状态筛选','');await button('全选');await button('删除选中原子 (3)');
        assert.match(await atomCount(),/9 个原子/);
        await set('按原子状态筛选','deleted');await button('全选');await button('还原选中原子 (3)');
        assert.match(await atomCount(),/12 个原子/);
        await set('按原子状态筛选','');await set('按子胞筛选','');
        assert.equal(await cdp.eval(`document.querySelector('.swb-atom-table [data-atom-check="0"]').checked`),true);
        await button('全不选');
        await click('.swb-atom-table button[aria-label="隐藏原子 ID 2"]');
        assert.match(await cdp.eval('document.querySelector(".swb-atom-table tr[data-hidden=true]").innerText'),/已隐藏/);
        await exported(12);
        await atomTableTab();
        const beforeDeleteIndex=await cdp.eval(`[...document.querySelectorAll(".swb-atom-table tbody tr")].findIndex(row=>row.querySelector('[aria-label="删除原子 ID 1"]'))`);
        await click('.swb-atom-table button[aria-label="删除原子 ID 1"]');
        assert.equal(await cdp.eval('[...document.querySelectorAll(".swb-atom-table tbody tr")].findIndex(row=>row.dataset.deleted==="true")'),beforeDeleteIndex);
        assert.match(await cdp.eval('document.querySelector(".swb-atom-table tr[data-deleted=true]").innerText'),/已删除/);
        assert.match(await atomCount(),/11 个原子/);
        await screenshot('130-atom-operations','.swb-atom-table',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');await wait('atom actions translate','document.querySelector(".swb-atom-table tr[data-deleted=true] .swb-atom-row-state")?.textContent==="Deleted"');
        await screenshot('131-atom-operations-en','.swb-atom-table',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await exported(11);
        await clickText('.swb-export button','对照原始结构');
        await wait('working-copy comparison opened','document.querySelector(".swb-compare-dialog").open');
        assert.match(await cdp.eval('document.querySelector(".swb-compare-changes").textContent'),/扩胞副本 · 9 个原子.*已删除 · 1 个原子/);
        await set('布局','overlay');
        assert.ok(await cdp.eval('document.querySelector(".swb-compare-overlay")'));
        await screenshot('139-working-copy-compare','.swb-compare-dialog',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('working-copy legend translated','document.querySelector(".swb-compare-changes").textContent.includes("Supercell replicas")');
        await screenshot('140-working-copy-compare-en','.swb-compare-dialog',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await button('关闭结构对比');
        await button('保存会话');
        await cdp.eval(`(() => {
            const key='rdt.structure.session.v1:periodic-boundary-fixture';
            const snapshot=JSON.parse(localStorage.getItem(key));
            snapshot.outsideOverrides=[
                {kind:'atom',state:'keep',atoms:[JSON.stringify(['3','O',1,0,0])],label:'Synthetic keep'},
                {kind:'atom',state:'hide',atoms:[JSON.stringify(['2','Si',1,0,0])],label:'Synthetic hide'}
            ];
            localStorage.setItem(key,JSON.stringify(snapshot));
        })()`);
        await restoreQuick();
        await wait('outside settings from fixture restored','document.querySelector(".swb-outside-list").children.length===2');
        await clickText('.swb [role=tab]','显示');
        await set('a 轴终点',2);
        assert.match(await atomCount(),/8 个原子/,'overlapping cells keep the deletion when the range changes');
        assert.match(await cdp.eval('document.querySelector(".swb-status").textContent'),/继承 2 项.*0 项无法对应/);
        assert.equal(await cdp.eval('document.querySelector(".swb-outside-list").children.length'),2);
        await atomTableTab();
        await click('.swb-atom-table tr[data-deleted=true] button[aria-label="还原原子 ID 1"]');
        await exported(9);
        await changeRange(2,1);assert.match(await shownRange(),/终点须大于起点/);
        assert.match(await atomCount(),/9 个原子/);
        await button('操作历史');
        assert.equal(await cdp.eval('document.querySelector(".swb-history-pane").hidden'),false);
        await screenshot('134-structure-history','.swb-history-pane',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');await wait('history translates','document.querySelector(".swb-history-pane h3")?.textContent==="Operation history"');
        await screenshot('135-structure-history-en','.swb-history-pane',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await cdp.eval(`(() => {
            const label=document.querySelector('.swb-frame-label');
            window.periodicFixture.frameRenders=0;
            window.periodicFixture.historyObserver=new MutationObserver(changes=>window.periodicFixture.frameRenders+=changes.length);
            window.periodicFixture.historyObserver.observe(label,{childList:true});
        })()`);
        await clickText('.swb-history-list button','0 · 初始状态');
        assert.match(await atomCount(),/3 个原子/);
        assert.equal(await cdp.eval('window.periodicFixture.frameRenders'),1,'a history jump renders just the final structure');
        const future=await cdp.eval('document.querySelector(".swb-history-list li:last-child button").textContent');
        await clickText('.swb-history-list button',future);
        assert.match(await atomCount(),/9 个原子/);
        assert.equal(await cdp.eval('window.periodicFixture.frameRenders'),2,'the reverse jump also renders once');
        await cdp.eval('window.periodicFixture.historyObserver.disconnect()');
        await button('恢复初始结构');
        await button('返回工具');
        await exported(3);
        await button('撤销');
        await exported(9);
        await clickText('.swb [role=tab]','编辑');
        await set('晶胞变化时','cartesian');await set('a X',35);
        await button('框选');
        const beforeCell=await canvasImage();
        await button('预览晶胞修改');
        const previewCell=await canvasImage();
        assert.notEqual(previewCell,beforeCell);
        const rect=await cdp.eval('document.querySelector(".swb-canvas").getBoundingClientRect().toJSON()');
        const box=async()=>{
            await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,x:rect.left+5,y:rect.top+5});
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:rect.right-5,y:rect.bottom-5});
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,x:rect.right-5,y:rect.bottom-5});
        };
        await box();assert.equal((await canvasImage())===previewCell,true,'preview box drag preserves camera');
        assert.match(await cdp.eval('document.querySelector(".swb-status").textContent'),/当前是结构预览/);
        await button('框选');
        assert.equal(await canvasImage(),beforeCell);
        await box();
        assert.match(await cdp.eval('document.querySelector(".swb-selection-status").textContent'),/已选/);
        await button('点选');
        await set('晶胞变化时','cartesian');await set('a X',35);
        await button('预览晶胞修改');await button('应用修改');
        assert.match((await exported(9))[1],/Lattice="35(?:\.0+)? /);
        assert.match(await cdp.eval('document.querySelector(".swb-export-source").textContent'),/当前工作副本.*9 个原子/);
        await clickText('.swb summary','导出结构图片');
        await set('图片分辨率','3');
        const pixels=await cdp.eval('(() => {const canvas=document.querySelector(".swb-canvas");return (canvas.clientWidth*3)+" × "+(canvas.clientHeight*3)+" px";})()');
        assert.equal(await cdp.eval('document.querySelector(".swb-image-size").textContent'),pixels);
        await button('保存图片');await wait('image produced','window.periodicFixture.images.length===1');
        assert.equal(await cdp.eval('(async()=>{const img=await createImageBitmap(window.periodicFixture.images[0]);return img.width+" × "+img.height+" px";})()'),pixels);
        await set('图片分辨率','custom');
        await set('宽度 (px)',800);
        assert.equal(await cdp.eval(field('高度 (px)')+'.valueAsNumber'),600,'locked aspect updates the paired dimension');
        await cdp.eval(field('锁定宽高比')+'.click()');
        await set('高度 (px)',1000);
        await wait('portrait crop guide on the canvas','!document.querySelector(".swb-image-guide").hidden');
        assert.equal(await cdp.eval('document.querySelector(".swb-image-size").textContent'),'800 × 1000 px');
        const ratio=await cdp.eval('(()=>{const r=document.querySelector(".swb-image-crop").getBoundingClientRect();return r.width/r.height;})()');
        assert.ok(Math.abs(ratio-.8)<.001);
        await screenshot('141-custom-image-size','.swb-view',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('custom image settings translate','!!'+field('Lock aspect ratio'));
        await screenshot('142-custom-image-size-en','.swb-view',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await button('保存图片');await wait('custom image produced','window.periodicFixture.images.length===2');
        assert.equal(await cdp.eval('(async()=>{const img=await createImageBitmap(window.periodicFixture.images[1]);return img.width+" × "+img.height+" px";})()'),'800 × 1000 px');
        await atomTableTab();
        await click('.swb-atom-table button[aria-label="删除原子 ID 1"]');
        await button('会话管理');
        await set('会话名称','Persistent geometry fixture');
        await cdp.eval(field('包含当前编辑副本')+'.click()');
        await button('保存命名会话');
        await wait('pinned edited draft saved','document.querySelector(".swb-session-dialog .swb-measure")?.textContent.includes("已保存视图和编辑副本")');
        await screenshot('136-session-with-draft','.swb-session-dialog',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('edited copy option translates','!!'+field('Include current edited copy'));
        await screenshot('137-session-with-draft-en','.swb-session-dialog',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await cdp.eval('stopPeriodicFixture();openPeriodicFixture()');
        await wait('workbench reopens on the original geometry','document.querySelector(".swb-frame-label")?.textContent.includes("3 个原子")');
        await button('会话管理');
        await set('已保存会话',await cdp.eval('JSON.parse(localStorage.getItem("rdt.structure.session.named.v2:periodic-boundary-fixture"))[0].id'));
        await button('恢复所选会话');
        await wait('named session restores its edited copy','document.querySelector(".swb-status").textContent.includes("已恢复会话的视图和编辑副本")');
        assert.match((await exported(8))[1],/Lattice="35(?:\.0+)? /);
        await atomTableTab();
        await click('.swb-atom-table tr[data-deleted=true] button[aria-label="还原原子 ID 1"]');
        assert.match((await exported(9))[1],/Lattice="35(?:\.0+)? /);
        await clickText('.swb [role=tab]','分析');
        assert.match(await cdp.eval('document.querySelector(".swb-msd .swb-analysis-source").textContent'),/原始轨迹/);
        assert.match(await cdp.eval('document.querySelector(".swb-analysis-overview").textContent'),/编辑后的单帧结构.*RDF 读取原始结构/);
        assert.match(await cdp.eval('document.querySelector(".swb-analysis-category .swb-analysis-source").textContent'),/当前工作副本/);
        assert.equal(await cdp.eval('JSON.stringify(window.periodicFixture.frame)'),source);
        await cdp.eval('stopPeriodicFixture()');
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        console.log('PASS periodic framing, filtered bulk atom actions, inline history, exact exported pixels, saved edited copy, analysis sources and unmodified input');
        return;
    }

    if (process.env.RDT_COORDINATION_ONLY==='1') {
        await wait('fixture home','!!document.querySelector("#downloadsHome")');
        await nav('文件');
        await wait('fixture server choice','!!document.querySelector("#serverChoices button")');
        await click('#serverChoices button');
        for (const tilt of [0,3]) {
            const input=['Synthetic octahedron','1','12 0 0',tilt+' 12 0','0 0 12','Ti O','1 7',
                'Cartesian','0 0 0','2 0 0','10 0 0','0 2 0',tilt+' 10 0','0 0 2','0 0 10','6 5 5',''].join('\n');
            f.files.set(perovskitePath,input);
            await listing();
            await clickText('#fileList .open .fileName','SrTiO3.vasp');
            await wait('eight atoms render','document.querySelector(".swb-frame-label")?.textContent.includes("8 个原子")');
            await clickText('.swb summary','配位分析');
            await atomTableTab();
            await clickText('.swb-atom-table button','#1');
            await set('邻居元素','O');
            await set('距离上限',2,'.swb-coordination');
            await button('计算邻居');
            const rows=()=>cdp.eval('[...document.querySelectorAll(".swb-neighbor-table tbody tr")].map(r=>[...r.cells].map(c=>c.textContent))');
            const table=await rows();
            assert.deepEqual(table.map(row=>row[0]),['#2 O','#3 O','#4 O','#5 O','#6 O','#7 O']);
            assert.deepEqual(table.map(row=>row[1]),Array(6).fill('2'));
            assert.deepEqual(table.map(row=>row[2]),['[0, 0, 0]','[-1, 0, 0]','[0, 0, 0]','[0, -1, 0]','[0, 0, 0]','[0, 0, -1]']);
            assert.equal(await cdp.eval('document.querySelector(".swb-polyhedron-status").textContent'),'8 面 · 12 边');
            await set('距离上限',1.99,'.swb-coordination');
            assert.deepEqual(await rows(),[],'changing the radius clears the previous shell');
            await button('计算邻居');
            assert.match(await cdp.eval('document.querySelector(".swb-coordination-status").textContent'),/配位数 0/);
            assert.equal(f.files.get(perovskitePath),input);
            await button('关闭工作台');
            await listing();
        }
        assert.deepEqual(cdp.errors,[]);
        assert.deepEqual(f.unexpected,[]);
        console.log('Coordination: orthogonal and tilted neighbor shifts, inclusive radius and polyhedra passed');
        return;
    }
    if (process.env.RDT_ATOM_TABLE_ONLY==='1') {
        await wait('fixture home','!!document.querySelector("#downloadsHome")');
        await cdp.eval(`openStructure(${q(sid)},${q(perovskitePath)},'poscar')`);
        await wait('five atoms render','document.querySelector(".swb-frame-label")?.textContent.includes("5 个原子")');
        if (screenshotDir) {
            await screenshot('170-mathpc-workbench-zh','.swb',true);
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('English workbench controls','document.querySelector(".swb [role=tab]")?.textContent==="Display"');
            await screenshot('153-workbench-en','.swb',true);
            await screenshot('171-mathpc-workbench-en','.swb',true);
            await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        }
        await button('收起画布工具');
        assert.equal(await cdp.eval('document.querySelector(".swb-view-controls").hidden'),true);
        await button('展开画布工具');
        assert.equal(await cdp.eval('document.querySelector(".swb-view-controls").hidden'),false);
        await button('收起工具');
        assert.equal(await cdp.eval('[...document.querySelectorAll(".swb button")].some(node=>node.textContent==="打开原子表")'),false);
        await button('展开工具');
        await atomTableTab();
        await wait('the atom table tab reveals the rows','!!document.querySelector(".rdt-pane.is-active .swb-atom-table tbody tr")');
        assert.equal(await cdp.eval('document.querySelector(".swb-inspector-shell").hidden'),false);
        assert.equal(await cdp.eval('document.querySelector(".swb-atom-table").contains(document.querySelector(".swb-constraints"))'),false);
        await click('[data-atom-check="2"]');
        await click('[data-atom-check="3"]');
        const selected=()=>cdp.eval('[...document.querySelectorAll(".swb-atom-table [data-atom-check]:checked")].map(el=>+el.dataset.atomCheck)');
        assert.deepEqual(await selected(),[2,3]);
        assert.match(await cdp.eval('document.querySelector(".swb-selection-status").textContent'),/2 个原子/);
        await screenshot('19-atom-groups','.swb-atom-table',true);
        if (screenshotDir) {
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('English atom table tab','document.querySelector(".swb [role=tab][aria-selected=true]")?.textContent==="Atom table"');
            await screenshot('126-workbench-atom-table-en','.swb-atom-table',true);
            await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        }

        await clickText('.swb [role=tab]','编辑');
        await clickText('.swb summary','原子约束');
        await clickText('.swb summary','单原子约束');
        await clickText('.swb summary','批量编辑约束');
        assert.match(await cdp.eval('document.querySelector(".swb-constraints [role=status]").textContent'),/2 \/ 5/);
        assert.equal(await cdp.eval(`${field('约束范围')}.value`),'selected');
        await screenshot('16-constraints','.swb-constraints',true);
        if (screenshotDir) {
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('English constraint card','document.querySelector(".swb-constraints > summary")?.textContent==="Atom constraints"');
            await screenshot('127-workbench-constraints-en','.swb-constraints',true);
            await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        }
        await button('应用约束');
        await atomTableTab();
        const atomStatuses=()=>cdp.eval('[...document.querySelectorAll(".swb-atom-table tbody tr")].map(tr=>tr.cells[3].textContent)');
        assert.deepEqual(await atomStatuses(),['未记录','未记录','固定','固定','未记录']);
        assert.deepEqual(await selected(),[2,3]);
        await set('按元素筛选','O');
        await clickText('.swb [role=tab]','编辑');
        await set('约束范围','filtered');
        await set('批量动作','free');
        await button('应用约束');await atomTableTab();
        assert.deepEqual(await atomStatuses(),['自由','自由','自由']);
        await button('全不选');await click('[data-atom-check="2"]');
        assert.match(await cdp.eval('document.querySelector(".swb-pick-coordinates").textContent'),/笛卡尔坐标.*分数坐标/);
        await clickText('.swb [role=tab]','分析');
        await clickText('.swb summary','空间群与标准晶胞');await button('识别空间群');
        await wait('perovskite symmetry is resolved','document.querySelector(".swb-standard-dialog[open]")!==null');
        await cdp.eval('document.querySelector(".swb-standard-dialog[open]").close()');
        await atomTableTab();await button('选中对称等价原子');
        assert.deepEqual(await selected(),[2,3,4]);
        await screenshot('154-atom-site-selection','.swb-atom-table',true);
        if (screenshotDir) {
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('English site actions','document.querySelector(".swb-atom-table").innerText.includes("Select symmetry equivalents")');
            await screenshot('155-atom-site-selection-en','.swb-atom-table',true);
            await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        }

        await button('保存会话');
        const key=q('rdt.structure.session.v1:'+JSON.stringify([sid,perovskitePath]));
        assert.equal(await cdp.eval(`JSON.parse(localStorage.getItem(${key})).toolTab`),'atoms');
        await clickText('.swb [role=tab]','显示');
        await restoreQuick();
        await wait('session restores the atom table','document.querySelector(".rdt-pane.is-active .swb-atom-table")');
        await cdp.eval(`(() => {const key=${key}, snapshot=JSON.parse(localStorage.getItem(key));snapshot.toolTab=1;localStorage.setItem(key,JSON.stringify(snapshot));})()`);
        await restoreQuick();
        await wait('legacy session number still points to Edit','document.querySelector(".swb [role=tab][aria-selected=true]")?.textContent==="编辑"');
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        console.log('PASS atom table has a direct tab, shared selections, independent constraints and compatible session restoration');
        return;
    }

    if (process.env.RDT_DEBUG_ONLY==='1') {
        await wait('fixture home','!!document.querySelector("#downloadsHome")');
        const crlf=root+'/qa,windows.txt', lf=root+'/qa-unix.txt';
        f.files.set(crlf,'İx [tag]\r\nsecond\r\n');
        f.files.set(lf,'İx [tag]\nsecond\n');
        for (let i=0;i<101;i++) f.files.set(root+'/QA-'+String(i).padStart(3,'0')+'.txt','fixture content');
        await cdp.eval(`openDir(${q(sid)},${q(root)})`);await listing();
        await cdp.eval(`openFile(${q(sid)},${q(crlf)})`);
        await wait('plain text reader','!!document.querySelector("#searchText")');
        await cdp.eval('document.querySelector("#searchText").value="[TAG]"');
        await click('#searchNext');
        assert.equal(await cdp.eval('document.querySelector("#content mark").textContent'),'[tag]');
        await cdp.eval('document.querySelector("#searchText").value="unmatched"');await click('#searchNext');
        assert.equal(await cdp.eval('!!document.querySelector("#content mark")'),false);
        console.log('PASS reader highlights the original Unicode text and clears an old match');

        await click('#editText');await wait('live editor','!!document.querySelector("#editArea")');
        await cdp.eval(`document.querySelector('#editArea').value+=${q('third\n')}`);
        await click('#editSave');
        await until('editor sent the original newline convention',()=>f.files.get(crlf)?.endsWith('third\r\n'));
        assert.equal(f.files.get(crlf),'İx [tag]\r\nsecond\r\nthird\r\n');
        await click('#closeSheet');f.files.set(lf,'İx [tag]\nsecond\nthird\n');
        await cdp.eval(`compareFiles({server:${q(sid)},path:${q(crlf)}},{server:${q(sid)},path:${q(lf)}})`);
        await wait('comparison ready','!!document.querySelector("#diffResult")');
        assert.ok((await cdp.eval('[...document.querySelectorAll("#diffResult span")].map(node=>node.textContent)')).every(text=>text.startsWith(' ')));
        await click('#closeSheet');
        console.log('PASS editor preserves CRLF and diff ignores newline spelling');

        await nav('文件');await listing();await click('#multi');
        await cdp.eval(`(() => {const field=document.querySelector('#filter');field.value='QA-';field.dispatchEvent(new Event('input'))})()`);
        await click('#more');
        await cdp.eval(`document.querySelectorAll('#fileList input[type=checkbox]').forEach(node=>node.click())`);
        assert.equal(await cdp.eval('selectedPaths.size'),100);
        assert.equal(await cdp.eval('document.querySelectorAll("#fileList input:checked").length'),100);
        await click('#multi');
        console.log('PASS multiple file selection enforces the stated limit');

        await cdp.eval(`fileMenu(${q(crlf)})`);await click('#favFile');
        await wait('favorite is stored','busyCount===0 && db.favorites.length===1');
        await nav('概览');
        await wait('comma filename is rendered once',`[...document.querySelectorAll('#app button')].some(node=>node.textContent.includes(${q(path.posix.basename(crlf))}))`);
        await cdp.eval('editFav(db.favorites[0])');
        assert.equal(await cdp.eval('document.querySelector("#favLogs").value'),path.posix.basename(crlf));
        await screenshot('124-favorite-filenames','#favLogs');
        if (screenshotDir) {
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('English shortcuts label','document.querySelector("#favLogs").previousElementSibling.textContent==="File shortcuts (one per line)"');
            await screenshot('125-favorite-filenames-en','#favLogs');
            await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        }
        await click('#saveFav');await wait('favorite updated','busyCount===0');
        assert.equal(f.calls.filter(row=>row.action==='editFavorite').at(-1).args.logs,JSON.stringify([path.posix.basename(crlf)]));
        console.log('PASS bookmarks keep filenames containing commas through the editor');

        await nav('文件');await listing();
        await cdp.eval('window.savedFixturePrompt=prompt;window.prompt=()=>"qa-folder"');
        f.deferRpc('fileOperation',root+'/qa-folder');
        try {
            await click('#makeDir');
            await until('folder request held',()=>f.calls.some(row=>row.action==='fileOperation' && row.args.op==='mkdir'));
            await nav('概览');
        } finally {f.releaseRpc();}
        await wait('folder operation complete','busyCount===0');
        assert.equal(await cdp.eval('page'), 'home');
        await cdp.eval('window.prompt=savedFixturePrompt');
        console.log('PASS remote file operation does not reopen a page the user left');

        await nav('文件');await click('#openInTerm');
        await wait('terminal ready','activeTerminal.ready && !activeTerminal.connecting');
        assert.deepEqual(f.calls.filter(row=>row.action==='ptyOpen').map(row=>row.args.directory),[root]);
        await nav('文件');
        assert.equal(await cdp.eval('activeTerminal.timer===null'),true);
        await click('#openInTerm');
        await wait('same directory keeps the current terminal','page==="terminal" && !busyCount && activeTerminal.ready');
        assert.equal(f.calls.filter(row=>row.action==='ptyInput').length,0);
        assert.equal(f.calls.filter(row=>row.action==='ptyOpen').length,1);
        console.log('PASS opening the terminal from Files keeps a live session and opens one new PTY when needed');

        await cdp.eval('new Promise(resolve=>activeTerminal.screen.write("\\x1b[?2004h",resolve))');
        await cdp.eval(`Object.defineProperty(navigator.clipboard,'readText',{configurable:true,value:async()=>${q('one\ntwo')}})`);
        await click('#termPasteBtn');
        await until('bracketed paste reaches the shell',()=>f.calls.some(row=>row.action==='ptyInput' && row.args.data==='\x1b[200~one\rtwo\x1b[201~'));
        console.log('PASS terminal paste honors the shell bracketed-paste mode');

        const previousReads=f.calls.filter(row=>row.action==='ptyRead').length;
        f.deferRpc('ptyRead',undefined);
        try {
            await until('terminal output read began',()=>f.calls.filter(row=>row.action==='ptyRead').length>previousReads);
            const before=f.calls.filter(row=>row.action==='ptyRead').length;
            await cdp.eval('new Promise(resolve=>setTimeout(resolve,180))');
            assert.equal(f.calls.filter(row=>row.action==='ptyRead').length,before);
            await click('#termReconnect');
        } finally {f.releaseRpc();}
        await wait('reconnected terminal','activeTerminal.ready && !activeTerminal.connecting');
        assert.equal(f.calls.filter(row=>row.action==='ptyOpen').length,2);
        console.log('PASS terminal reads stay sequential while reconnecting');

        await nav('作业');await click('#loadJobs');
        await wait('jobs displayed','document.querySelector("#jobsResult").textContent.includes("silicon-relax")');
        await cdp.eval(`(() => {
            window.savedDebugRpc=rpc;
            rpc=(act,...args)=>act==='jobs' ? new Promise(resolve=>window.releaseDebugJobs=()=>resolve({text:'123|stale-result|RUNNING|compute|1|node|1|00:01:00|'})) : savedDebugRpc(act,...args);
        })()`);
        await click('#loadJobs');await wait('job query held','!!window.releaseDebugJobs');
        await cdp.eval(`(() => {const node=document.querySelector('#scheduler');for (const type of ['pbs','slurm']) {node.value=type;node.dispatchEvent(new Event('change'));}releaseDebugJobs();rpc=savedDebugRpc;})()`);
        assert.equal(await cdp.eval('document.querySelector("#jobsResult").textContent'),'');
        console.log('PASS changing scheduler invalidates both displayed results and in-flight results');
        await require("./desktop-failures.cjs")({cdp,wait,click,nav,assert,f});
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        return;
    }

    if (process.env.RDT_RELIABILITY_ONLY==='1') {
        await wait('fixture home','!!document.querySelector("#downloadsHome")');
        f.files.set(lammpsLog,'LAMMPS (29 Sep 2021)\nunits metal\nrun 10\nStep Temp\n0 300\n10 301\nLoop time of 0.1 on 1 procs\n');
        await cdp.eval(`openDir(${q(sid)},${q(lammpsLog)})`);
        await wait('direct path opens the LAMMPS analysis','!!document.querySelector(".lammps-analysis")');
        console.log('PASS file routing: direct LAMMPS path opens its analyzer');

        const readerPath=root+'/reader-position.log';
        f.files.set(readerPath,'reader works without a saved position');
        await cdp.eval(`openFile(${q(sid)},${q(readerPath)})`);
        await wait('reader fallbacks to the file end','document.querySelector("#content")?.textContent.includes("reader works without a saved position")');
        console.log('PASS text reader: failed position lookup leaves text accessible');

        await cdp.eval('openTransfers()');
        const activeTransfer={id:'rdt-cancel',name:'fixture upload',method:'regular',direction:'upload',status:'running',server:sid,done:1,total:3};
        const transferEvent=state=>cdp.eval(`onNative("transferProgress",${q({...activeTransfer,...state})})`);
        const cancelSelector='[data-tid="rdt-cancel"] button';
        await transferEvent({});
        f.deferRpc('cancelUpload',undefined);
        try {
            await click(cancelSelector);
            await until('one cancellation request',()=>f.calls.filter(row=>row.action==='cancelUpload').length===1);
            await transferEvent({done:2});
            assert.equal(await cdp.eval(`document.querySelector(${q(cancelSelector)}).disabled`),true);
            await screenshot('122-transfer-canceling','[data-tid="rdt-cancel"]');
            if (screenshotDir) {
                await cdp.eval('window.rdtLocale.setLanguage("en")');
                await wait('English pending cancellation','document.querySelector(\'[data-tid="rdt-cancel"] button\').textContent==="Canceling…"');
                await screenshot('123-transfer-canceling-en','[data-tid="rdt-cancel"]');
                await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
            }
        } finally {f.releaseRpc();}
        await transferEvent({status:'cancelled'});
        console.log('PASS active transfers: progress redraw preserves pending cancellation');
        await require('./transfers-live.cjs')({assert,cdp,wait,click,screenshot,transferEvent,activeTransfer,sid,root});

        await click('[data-ttab="download"]');
        await wait('initial transfer history settled','!historyRefreshRunning');
        await cdp.eval(`(() => {
            window.realReliabilityRpc=rpc;window.realReliabilityConfirm=confirm;
            window.confirm=()=>true;
            rpc=(action,...args)=>{
                if(action==='transferHistorySnapshot') return window.releaseOldHistory ? Promise.resolve({downloadHistory:[]}) :
                    new Promise(resolve=>window.releaseOldHistory=()=>resolve({downloadHistory:[{name:'old'}]}));
                if(action==='downloadHistoryClear') return new Promise(resolve=>window.releaseClearHistory=()=>resolve({downloadHistory:[]}));
                return realReliabilityRpc(action,...args);
            };
            void refreshTransferHistory();
        })()`);
        await wait('old history request held','!!window.releaseOldHistory');
        await click('#trClear');
        await wait('clear request held','!!window.releaseClearHistory');
        await nav('概览');
        await cdp.eval('releaseClearHistory()');
        await wait('clear request completed','busyCount===0');
        await cdp.eval('releaseOldHistory()');
        await wait('older lookup discarded','!historyRefreshRunning');
        assert.equal(await cdp.eval('!!document.querySelector("#downloadsHome") && db.downloadHistory.length===0'),true);
        await cdp.eval('rpc=realReliabilityRpc;window.confirm=realReliabilityConfirm');
        console.log('PASS transfer history: old results cannot restore records or reopen the transfer page');

        await nav('作业');
        await cdp.eval(`(() => {
            window.realReliabilityRpc=rpc;
            rpc=(action,...args)=>action==='jobs' ? new Promise(resolve=>window.releaseReliabilityJobs=()=>resolve({text:''})) :
                realReliabilityRpc(action,...args);
        })()`);
        try {
            await click('#loadJobs');await wait('current-job request started','!!window.releaseReliabilityJobs');
            await click('#historyJobs');
            await wait('history replaces current query','document.querySelector("#jobsResult")?.textContent.includes("finished-fixture")');
        } finally {
            await cdp.eval('releaseReliabilityJobs();rpc=realReliabilityRpc');
        }
        assert.match(await cdp.eval('document.querySelector("#jobsResult").textContent'),/finished-fixture/);
        console.log('PASS job list: a slow queue query cannot replace newer history');
        await click('[data-usage="today"]');
        await wait('explicit zero CPU time stays zero','document.querySelector("#usageResult")?.textContent.includes("合计 0 核时")');
        await cdp.eval(`(() => {
            window.oldUsageRpc=rpc;
            rpc=(action,...args)=>action==='jobUsage' ? Promise.resolve({
                text:'42|alpha|beta|COMPLETED|2026-12-03T00:00:00|2026-12-03T00:30:00|00:30:00|1|8|04:00:00'
            }) : oldUsageRpc(action,...args);
        })()`);
        await click('[data-usage="today"]');
        await wait('pipe in a job name preserves core-hours','document.querySelector("#usageResult")?.textContent.includes("合计 4 核时")');
        assert.equal(await cdp.eval('elapsedLabel("00:00:42")'),'42 秒');
        await cdp.eval(`rpc=async (action,...args)=>{
            if (action==='jobUsage') return {text:'42|alpha|beta|COMPLETED|2026-12-10T23:00:00|2026-12-11T01:00:00|02:00:00|1|8|16:00:00'};
            if (action==='jobHistory') return {text:'42|alpha|beta|COMPLETED|0:0|00:30:00|compute|1|8|n1|04:00:00'};
            if (action==='jobs') return {text:'42|alpha|beta|RUNNING|compute|1|n1|8|30:00|N/A\\n43|relax|PENDING|compute|4||128|0:00|N/A'};
            return oldUsageRpc(action,...args);
        }`);
        await click('#historyJobs');
        await wait('historical job name with separator retains node count and CPUTime',
            'document.querySelector("#jobsResult").textContent.includes("alpha|beta") && document.querySelector("#jobsResult").textContent.includes("核时 4")');
        await click('#loadJobs');
        await wait('pending CPU requests excluded from occupied resources',
            'document.querySelector("#jobsSummary").textContent.includes("1 节点 · 8 核 · 核时合计 4") && document.querySelector("#jobsSummary").textContent.includes("排队中 1")');
        assert.match(await cdp.eval('document.querySelector("#jobsResult").textContent'),/alpha\|beta.*RUNNING.*申请资源.*128 核/s);
        await cdp.eval('document.querySelector("#usageStart").value="2026-12-10";document.querySelector("#usageEnd").value="2026-12-11"');
        await click('#usageCustom');
        await wait('split one job across midnight without double-counting',
            'document.querySelector("#usageResult").textContent.includes("1 个作业 · 覆盖 2 天") && [...document.querySelectorAll("#usageResult .between")].filter(r=>r.textContent.includes("8 核时")).length===2');
        assert.deepEqual(await cdp.eval(`(() => {
            const d=new Map();splitJobHours(d,'2026-02-28T22:30:00','2026-03-02T00:00:00','1-01:30:00',51);
            return [...d].map(([date,row])=>[date,row.hours]);
        })()`),[['2026-02-28',3],['2026-03-01',48]]);
        await screenshot('186-job-accounting','#jobsSummary',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English daily and pending summary',
            'document.querySelector("#usageResult").innerText.includes("16 core-hours") && document.querySelector("#jobsSummary").innerText.includes("Pending")');
        await screenshot('187-job-accounting-en','#jobsSummary',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await cdp.eval('rpc=oldUsageRpc');
        await click('#historyJobs');
        await wait('restore history after scheduler samples','document.querySelector("#jobsResult").textContent.includes("finished-fixture")');
        console.log('PASS Slurm pending resources, delimited names and daily core-hour allocation');
        const usageCalls=f.calls.filter(row=>row.action==='jobUsage').length;
        await cdp.eval('document.querySelector("#usageStart").value="2026-12-02";document.querySelector("#usageEnd").value="2026-12-01"');
        await click('#usageCustom');
        assert.equal(f.calls.filter(row=>row.action==='jobUsage').length,usageCalls);
        console.log('PASS job accounting: zero core-hours are valid and reversed dates are rejected');
        await clickText('#jobsResult button','详情 / 操作');
        await wait('job detail preserves spaces','document.querySelector("#jobGrouped")?.textContent.includes("/fixture/Si relaxation/job.out")');
        await wait('missing job output does not hide details','document.querySelector("#jobProgress")?.innerText.includes("文件不存在")');
        await cdp.eval('window.savedReliabilityOpenDir=openDir;openDir=(server,path)=>window.openedReliabilityDir=path');
        await clickText('#jobActions button','打开工作目录');
        assert.equal(await cdp.eval('window.openedReliabilityDir'),'/fixture/Si relaxation');
        await cdp.eval('openDir=savedReliabilityOpenDir');
        console.log('PASS job details: paths containing spaces remain usable');

        await cdp.eval(`(async()=>{
            const watched={server:${q(sid)},scheduler:'slurm',id:'17012',name:'fixture-job'};
            window.reliabilityWatch=watched;
            db.watched=[watched];
            window.oldWatchRpc=rpc;
            window.serverWatches=[];
            rpc=async(action,args,...rest)=>{
                if (action==='pollWatches') return {watched:serverWatches};
                if (action==='watchJob' || action==='unwatchJob') {
                    if (action==='watchJob' && (!serverWatches.length || args.watch===true)) serverWatches=[watched];
                    else serverWatches=[];
                    return {watched:serverWatches};
                }
                return oldWatchRpc(action,args,...rest);
            };
            jobDetail(${q(sid)},'slurm','17012','fixture-job');
        })()`);
        await wait('job detail has a cached watched state','[...document.querySelectorAll("#jobActions button")].some(b=>b.textContent==="取消关注")');
        await clickText('#jobActions button','取消关注');
        await wait('unwatch completes','!document.querySelector("#jobActions")');
        assert.deepEqual(await cdp.eval('serverWatches'),[],'unwatch cannot re-add a watch removed in another window');
        await cdp.eval(`db.watched=[];serverWatches=[reliabilityWatch];jobDetail(${q(sid)},'slurm','17012','fixture-job');`);
        await wait('job detail shows a cached unwatched state','[...document.querySelectorAll("#jobActions button")].some(b=>b.textContent==="关注作业")');
        await clickText('#jobActions button','关注作业');
        await wait('watch completes','!document.querySelector("#jobActions")');
        assert.equal(await cdp.eval('serverWatches.length'),1,'watch cannot remove a watch added in another window');
        f.state.watched=await cdp.eval('serverWatches');
        await cdp.eval('rpc=oldWatchRpc');
        console.log('PASS job watch changes are safe with a stale overview');

        await nav('概览');
        await cdp.eval(`(async()=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
            const frames=[0,1,2].map((step)=>({step,units:'angstrom',cell:[[6,0,0],[0,6,0],[0,0,6]],origin:[0,0,0],pbc:[true,true,true],
                atoms:[{id:1,element:'Si',position:[step,0,0]}]}));
            window.reliabilityFrames=[];
            window.openReliabilityWorkbench=(count,initialFocus)=>mountWorkbench(host,{path:'fixture.xyz',sessionKey:'reliability-fixture',initialFocus,
                source:{format:'xyz',trajectory:true,count,indexing:!count,watchIndex(change){window.updateReliabilityIndex=change;},
                    async getFrame(i){reliabilityFrames.push(i);if(i===window.heldReliabilityFrame) await new Promise(resolve=>window.releaseReliabilityFrame=resolve);return frames[i];}},
                onClose(){},onExportImage:()=>new Promise(resolve=>window.releaseReliabilityImage=resolve)});
            window.closeReliability=openReliabilityWorkbench(0);
        })()`);
        await cdp.eval('updateReliabilityIndex({count:3,indexing:false})');
        await frame(1,0);
        console.log('PASS streaming: arrival of the first indexed frame opens it automatically');
        const scrub=(value,type)=>cdp.eval(`(() => {const slider=document.querySelector('.swb-timeline input[type=range]');slider.value=${q(String(value))};slider.dispatchEvent(new Event(${q(type)}));})()`);
        await cdp.eval('window.heldReliabilityFrame=1');
        await scrub(2,'input');
        await wait('held frame read started','!!window.releaseReliabilityFrame');
        await scrub(2,'change');
        await cdp.eval('window.heldReliabilityFrame=null;releaseReliabilityFrame();delete window.releaseReliabilityFrame');
        await frame(2,1);
        assert.deepEqual(await cdp.eval('reliabilityFrames'),[0,1]);
        await cdp.eval('window.heldReliabilityFrame=2');
        await scrub(3,'change');
        await wait('next frame is held','!!window.releaseReliabilityFrame');
        await scrub(2,'change');
        assert.equal(await cdp.eval('[...document.querySelectorAll(".swb button")].find(node=>node.textContent==="保存会话").disabled'),false);
        await cdp.eval('window.heldReliabilityFrame=null;releaseReliabilityFrame();delete window.releaseReliabilityFrame');
        await frame(2,1);
        console.log('PASS trajectory slider: duplicate releases coalesce and returning to the displayed frame cancels the pending view');

        await cdp.eval(`localStorage.setItem('rdt.structure.session.named.v2:reliability-fixture',JSON.stringify([null,{id:'bad',name:'broken',state:{}},{id:'good',name:'usable',state:{ordinal:1,cutoff:{angstrom:[null,['Si|Si',2],6]}}}]))`);
        await button('会话管理');
        assert.equal(await cdp.eval(field('已保存会话')+'.options.length'),1);
        await button('恢复所选会话');
        await wait('valid session restores despite malformed rows','document.querySelector(".swb-status").textContent.includes("已恢复")');
        console.log('PASS sessions: damaged entries and cutoff rows do not prevent restoring a valid session');

        await button('复制当前帧');
        await clickText('.swb [role=tab]','编辑');
        await clickText('.swb summary','晶胞');
        await set('晶胞变化时','cartesian');await set('a X',12);
        await button('预览晶胞修改');
        assert.match(await cdp.eval('document.querySelector(".swb-legend-list").textContent'),/Si × 1/);
        assert.equal(await cdp.eval('[...document.querySelectorAll(".swb button")].find(node=>node.textContent==="保存会话").disabled'),true);
        await button('取消预览');
        console.log('PASS edit preview: saving waits for confirmation');
        await button('返回轨迹');await clickText('.swb [role=tab]','导出');
        await clickText('.swb summary','导出结构图片');await button('保存图片');
        await wait('image save is held','!!window.releaseReliabilityImage');
        await set('原始步号','999');await button('查找');
        await wait('newer lookup displays a warning','document.querySelector(".swb-status").textContent.includes("找不到原始步号")');
        await cdp.eval('releaseReliabilityImage(true)');
        await wait('save returns to ready','[...document.querySelectorAll(".swb button")].some(node=>node.textContent==="保存图片" && !node.disabled)');
        assert.match(await cdp.eval('document.querySelector(".swb-status").textContent'),/找不到原始步号/);
        console.log('PASS image export: late completion does not overwrite a newer navigation error');
        await cdp.eval('closeReliability()');
        await cdp.eval('window.closeReliability=openReliabilityWorkbench(3,{ordinal:8,step:999})');
        await frame(1,0);
        await wait('invalid linked frame reports the issue','document.querySelector(".swb-status").textContent.includes("轨迹中未找到联动帧")');
        await cdp.eval('closeReliability()');
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        return;
    }

    if (process.env.RDT_STYLE_ONLY==='1') {
        await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
        const marker=await cdp.eval(`(async () => {
            const {mountViewport}=await import('/structure/visual/viewport.mjs');
            const canvas=document.createElement('canvas');
            Object.assign(canvas.style,{position:'fixed',left:'-800px',top:'0',width:'600px',height:'400px'});
            document.body.append(canvas);
            const viewport=mountViewport(canvas,{}),ctx=canvas.getContext('2d');
            const original=CanvasRenderingContext2D.prototype.putImageData;
            const atoms=[{id:1,element:'H',position:[0,0,-5],movable:[false,true,true]},
                {id:2,element:'Si',position:[0,0,5],movable:[true,true,true]}];
            const scene={background:'#000000',projection:'orthographic',renderMode:'atoms',angstrom:true,size:4,lighting:{material:'flat'}};
            const yellow=(context,ratio=1)=>{
                const data=context.getImageData(255*ratio,155*ratio,90*ratio,90*ratio).data;
                let pixels=0;
                for (let i=0;i<data.length;i+=4) if(data[i]>230 && data[i+1]>165 && data[i+1]<211 && data[i+2]<66) pixels++;
                return pixels;
            };
            const draw=async (offset,overlays=true,opacity=1)=>{
                viewport.update({atoms:[atoms[0],{...atoms[1],position:[offset,0,5]}]},-1,[],{...scene,overlays,
                    atomOpacityFor:atom=>atom.id===2 ? opacity : 1});
                await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                return yellow(ctx,canvas.width/600);
            };
            const exportedCount=async()=>{
                const bitmap=await createImageBitmap(await viewport.capture({format:'png',transparent:true,scale:1}));
                const exported=new OffscreenCanvas(600,400).getContext('2d');
                exported.drawImage(bitmap,0,0);bitmap.close();
                return yellow(exported);
            };
            try {
                viewport.setCamera({yaw:0,pitch:0,zoom:1,panX:0,panY:0,extent:10,center:[0,0,0]});
                const crop=document.createElement('canvas');crop.width=630;crop.height=160;
                const strip=crop.getContext('2d');
                strip.fillStyle='#27354a';strip.fillRect(0,0,crop.width,crop.height);
                const count=[];
                for (const [i,offset] of [5,1.65,0].entries()) {
                    count.push(await draw(offset));
                    const ratio=canvas.width/600;
                    strip.drawImage(canvas,220*ratio,120*ratio,208*ratio,160*ratio,i*210,0,208,160);
                }
                const exportedCovered=await exportedCount();
                await draw(1.65);const exportedPartial=await exportedCount();
                await draw(0,true,.15);const transparentFront=yellow(ctx,canvas.width/600);
                CanvasRenderingContext2D.prototype.putImageData=function(){throw Error('Use the canvas fallback');};
                const fallback=[await draw(5),await draw(1.65),await draw(0)];
                const fallbackExported=await exportedCount();
                return {count,fallback,exportedCovered,exportedPartial,fallbackExported,transparentFront,hidden:await draw(5,false),strip:crop.toDataURL()};
            } finally {CanvasRenderingContext2D.prototype.putImageData=original;viewport.dispose();canvas.remove();}
        })()`);
        for (const [visible,partial,covered] of [marker.count,marker.fallback]) {
            assert.ok(visible>partial && partial>0,'a foreground atom covers only the overlapping part of a fixed marker');
            assert.equal(covered,0,'a foreground atom can completely cover the mark');
        }
        assert.equal(marker.exportedCovered,0,'export also hides a fully covered marker');
        assert.equal(marker.fallbackExported,0,'the fallback export also hides a fully covered marker');
        assert.ok(marker.exportedPartial>0,'export retains the uncovered part of the ring');
        assert.ok(marker.transparentFront>0,'translucent foreground atoms allow the rear ring to show through');
        assert.equal(marker.hidden,0,'switching off fixed markers removes them');
        if (screenshotDir) {
            await fs.mkdir(screenshotDir,{recursive:true});
            await fs.writeFile(path.join(screenshotDir,'121-fixed-atom-occlusion.png'),Buffer.from(marker.strip.split(',')[1],'base64'));
        }
        await nav('文件');await wait('fixture server choice','!!document.querySelector("#serverChoices button")');
        await click('#serverChoices button');await listing();
        const load=async (path,format)=>{
            await cdp.eval(`openStructure(${q(sid)},${q(path)},${q(format)})`);
            await wait('structure is ready',`document.querySelector('.swb-path')?.textContent===${q(path)} && document.querySelector('.swb-frame-label')?.textContent.includes('个原子')`);
        };
        await load(perovskitePath,'poscar');
        const legendAboveCanvas=await cdp.eval(`(() => {
            const legend=document.querySelector('.swb-view-controls .swb-legend');
            const canvas=document.querySelector('.swb-canvas');
            return legend?.open && legend.getBoundingClientRect().bottom<=canvas.getBoundingClientRect().top &&
                !document.querySelector('.swb-inspector .swb-legend') && legend.querySelectorAll('li').length===3;
        })()`);
        assert.equal(legendAboveCanvas,true,'element legend is expanded above the canvas by default');
        assert.equal(await cdp.eval(field('自定义角度 (°)')+'.value'),'');
        await set('旋转轴','2');await set('自定义角度 (°)',10);
        const original=await canvasImage();await button('旋转视图');const turned=await canvasImage();
        assert.ok(turned!==original);
        await button('撤销');assert.equal((await canvasImage())===original,true);
        await button('重做');assert.equal((await canvasImage())===turned,true);
        await set('自定义角度 (°)',-37.5);
        await cdp.eval(`${field('自定义角度 (°)')}.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
        const customView=await canvasImage();
        assert.ok(customView!==turned,'negative fractional rotation moves the structure');
        await button('撤销');assert.equal((await canvasImage())===turned,true);
        await button('重做');assert.equal((await canvasImage())===customView,true);
        await set('全部原子大小 (%)',135);
        await button('撤销');assert.equal(await cdp.eval(field('全部原子大小 (%)')+'.valueAsNumber'),100);
        await button('重做');assert.equal(await cdp.eval(field('全部原子大小 (%)')+'.valueAsNumber'),135);
        const actions='.swb-style-presets';
        const readCamera=async path=>{
            await button('保存会话');
            return cdp.eval(`JSON.parse(localStorage.getItem(${q('rdt.structure.session.v1:'+JSON.stringify([sid,path]))})).camera`);
        };
        await click(actions+' > summary');
        const nameField=field('样式名称');
        const typeStyleName=async text=>{
            const {x,y}=await cdp.eval(`(() => {
                const node=${nameField};node.scrollIntoView({block:'center'});
                const rect=node.getBoundingClientRect();return {x:rect.left+8,y:rect.top+rect.height/2};
            })()`);
            await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
            assert.equal(await cdp.eval(`document.activeElement===${nameField}`),true);
            await cdp.send('Input.insertText',{text});
            assert.equal(await cdp.eval(nameField+'.value'),text);
        };
        await typeStyleName('Crystal appearance');await button('保存样式');
        await setImageRadius('a',1);await set('晶胞外原子样式','solid');
        const solid=await canvasImage();await set('晶胞外原子样式','translucent');
        assert.ok((await canvasImage())!==solid,'solid and translucent mirrors paint differently');
        await button('＋');await button('＋');
        const savedCamera=await readCamera(perovskitePath);
        await set('保存内容','system');await set('样式名称','SrTiO3 system');await button('保存样式');
        await set('自定义角度 (°)',5);
        await screenshot('119-system-style-view',actions,true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('style controls switch to English',`document.querySelector('${actions} > summary')?.textContent==='Style presets'`);
        await screenshot('120-system-style-view-en',actions,true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await setImageRadius('a',0);await set('晶胞外原子样式','dash');await button('重置视图');
        const beforeApply=await readCamera(perovskitePath);
        await button('应用样式');
        assert.match(await cdp.eval('document.querySelector(".swb-periodic").textContent'),/额外显示 2 个晶胞/);
        assert.equal(await cdp.eval(field('晶胞外原子样式')+'.value'),'translucent');
        const {panX:appliedX,panY:appliedY,...appliedCamera}=await readCamera(perovskitePath);
        const {panX:savedX,panY:savedY,...savedView}=savedCamera;
        assert.deepEqual(appliedCamera,savedView,'other camera fields round-trip exactly on the original geometry');
        // Pan is normalized to the viewport and multiplied back, which can change its last bit.
        assert.ok(Math.abs(appliedX-savedX)<1e-9 && Math.abs(appliedY-savedY)<1e-9,'the same geometry preserves subpixel pan');
        await typeStyleName('SrTiO3 system');await button('保存样式');
        assert.deepEqual(cdp.dialogs,[],'same-name confirmation stays inside the panel');
        await clickText(actions+' button','取消');
        assert.equal(await cdp.eval(`document.activeElement===${nameField} && ${nameField}.value==='SrTiO3 system'`),true);
        await button('保存样式');await button('替换样式');
        assert.equal(await cdp.eval(nameField+'.value'),'');
        assert.equal(await cdp.eval(field('已保存样式')+'.options.length'),2);
        await button('撤销');assert.equal(await cdp.eval(field('a 轴终点')+'.value'),'1');
        assert.deepEqual(await readCamera(perovskitePath),beforeApply,'undo restores display and camera together');
        await button('重做');assert.deepEqual(await readCamera(perovskitePath),{...appliedCamera,panX:appliedX,panY:appliedY});
        await clickText('.swb [role=tab]','编辑');
        await chooseAtom();await clickText('.swb [role=tab]','显示');
        await button('应用样式');
        assert.match(await cdp.eval('document.querySelector(".swb-selection-status").innerText'),/原子 #1/,
            'reapplying the same system style preserves the current pick');

        const presetList=field('已保存样式');
        await cdp.eval(`(() => {
            const frame=document.createElement('iframe');frame.hidden=true;document.body.append(frame);
            const storage=frame.contentWindow.localStorage;
            const key='rdt.structure.style-presets.v1', rows=JSON.parse(storage.getItem(key));
            storage.setItem(key,JSON.stringify([...rows,{...rows[0],id:'other-window',name:'Other window'}]));
            frame.remove();
        })()`);
        await wait('another window updates the style list',`${presetList}.options.length===3`);
        assert.equal(await cdp.eval(presetList+'.selectedOptions[0].textContent'),'SrTiO3 system');

        await click('.swb-legend > summary');
        await set('旋转轴','1');await set('自定义角度 (°)',-7.5);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        const quickKey='rdt.structure.session.v1:'+JSON.stringify([sid,perovskitePath]);
        await button('Save session');
        assert.ok(await cdp.eval(`JSON.parse(localStorage.getItem(${q(quickKey)})).panels.some(([key,open])=>key==='样式预设' && open)`),
            'the English interface records language-independent panel keys');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        const choosePreset=name=>cdp.eval(`(() => {const list=${field('已保存样式')};list.value=[...list.options].find(option=>option.textContent===${q(name)}).value;list.dispatchEvent(new Event('change'));})()`);
        await button('关闭工作台');
        await load(perovskitePath,'poscar');
        assert.equal(await canvasImage(),original,'reopening the same file starts with default appearance and view');
        assert.equal(await cdp.eval(field('自定义角度 (°)')+'.value'),'');
        await cdp.eval(`(() => {
            const key=${q(quickKey)}, saved=JSON.parse(localStorage.getItem(key));
            saved.panels=saved.panels.map(([label,open])=>[label==='样式预设' ? 'Style presets' : label,open]);
            saved.fields.rotationAngle='10';
            delete saved.fields.customAngle;
            localStorage.setItem(key,JSON.stringify(saved));
        })()`);
        await restoreQuick();
        await wait('explicit quick save restoration','document.querySelector(".swb-status").textContent.includes("已恢复")');
        assert.match(await cdp.eval('document.querySelector(".swb-periodic").textContent'),/额外显示 2 个晶胞/);
        assert.equal(await cdp.eval(`document.querySelector('${actions}').open`),true,'older English panel keys reopen in Chinese');
        assert.equal(await cdp.eval('document.querySelector(".swb-view-controls .swb-legend").open'),false,'session restores the legend collapse state at its new location');
        assert.equal(await cdp.eval(field('旋转轴')+'.value'),'1');
        assert.equal(await cdp.eval(field('自定义角度 (°)')+'.valueAsNumber'),10,'a saved angle preset migrates to the field');
        assert.equal(await cdp.eval(field('自定义角度 (°)')+'.closest("[hidden]")===null'),true);
        await button('会话管理');await set('会话名称','显示');await button('保存命名会话');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.equal(await cdp.eval(field('Saved sessions')+'?.selectedOptions[0].textContent'),'显示');
        await button('Restore Selected Session');
        await wait('English restore has a success message','document.querySelector(".swb-status").textContent==="Saved session restored."');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        assert.equal(await cdp.eval('document.querySelector(".swb-session-dialog").open'),false);
        await button('关闭工作台');
        f.files.set(noCellPath,'3\nSynthetic molecule\nO 0 0 0\nH 0.9 0 0\nH 0 0.9 0\n');
        await load(noCellPath,'extxyz');
        assert.equal(await cdp.eval(field('从哪边看')+'.disabled'),false,'Cartesian views remain available without a cell');
        const moleculeView=await canvasImage();
        await set('旋转轴','1');await set('自定义角度 (°)',5);await button('旋转视图');
        assert.notEqual(await canvasImage(),moleculeView,'numeric rotation works without a cell');
        await button('关闭工作台');
        f.files.set(slabPath,perovskite.replace('1.0\n','1.5\n').replace('1 1 3','1 1 2').replace('0 0.5 0.5\n',''));
        await load(slabPath,'poscar');await click(actions+' > summary');await choosePreset('SrTiO3 system');await button('应用样式');
        assert.match(await cdp.eval('document.querySelector(".swb-periodic").textContent'),/额外显示 2 个晶胞/);
        assert.equal(await cdp.eval(field('晶胞外原子样式')+'.value'),'translucent');
        const scaledCamera=await readCamera(slabPath);
        assert.deepEqual(scaledCamera.orientation,savedCamera.orientation);
        assert.equal(scaledCamera.zoom,savedCamera.zoom);
        assert.ok(scaledCamera.extent>savedCamera.extent,'a larger cell uses the target framing bounds');
        assert.match(await cdp.eval(`document.querySelector('${actions} [role=status]').textContent`),/需要相同的原子编号与顺序/);
        await cdp.eval(`(() => {const key='rdt.structure.style-presets.v1';const rows=JSON.parse(localStorage.getItem(key));
          delete rows.find(row=>row.kind==='system').style.view;localStorage.setItem(key,JSON.stringify(rows));})()`);
        await button('重置视图');await set('晶胞外原子样式','dash');
        const beforeLegacy=await readCamera(slabPath);
        await choosePreset('SrTiO3 system');await button('应用样式');
        assert.equal(await cdp.eval(field('晶胞外原子样式')+'.value'),'translucent');
        assert.deepEqual(await readCamera(slabPath),beforeLegacy,'older presets continue to apply appearance without moving the camera');
        await button('关闭工作台');await load(outsidePath,'extxyz');
        await click(actions+' > summary');await set('全部原子大小 (%)',90);
        await choosePreset('SrTiO3 system');await button('应用样式');
        assert.equal(await cdp.eval(field('全部原子大小 (%)')+'.valueAsNumber'),90);
        const cameraBeforeBasic=await readCamera(outsidePath);
        await choosePreset('Crystal appearance');await button('应用样式');
        assert.equal(await cdp.eval(field('全部原子大小 (%)')+'.valueAsNumber'),135);
        assert.deepEqual(await readCamera(outsidePath),cameraBeforeBasic,'portable appearance has no camera side effects');
        await button('收起工具');
        assert.ok(await cdp.eval('document.querySelector(".swb-view-controls .swb-legend-list li").getClientRects().length'));
        await click('.swb-legend > summary');
        await wait('element legend closes','!document.querySelector(".swb-view-controls .swb-legend").open');
        assert.equal(await cdp.eval('document.querySelector(".swb-legend-list li").getClientRects().length'),0);
        await click('.swb-legend > summary');
        await wait('element legend reopens','document.querySelector(".swb-view-controls .swb-legend").open');
        assert.ok(await cdp.eval('document.querySelector(".swb-view-controls .swb-legend-list li").getClientRects().length'));
        await button('展开工具');

        await button('关闭工作台');await listing();await openSource();await frame(1,4);
        await set('表面材质','flat');
        await cdp.eval(`window.fixture.sampleImageColor=[...document.querySelectorAll('.swb-legend-list li')]
            .find(node=>node.textContent.startsWith('Si')).firstElementChild.style.backgroundColor.match(/[0-9]+/g).map(Number)`);
        await clickText('.swb [role=tab]','编辑');await chooseAtom();
        await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
        await clickText('.swb [role=tab]','显示');
        const hiddenView=await canvasImage();
        const ready=()=>wait('frame controls are ready','[...document.querySelectorAll(".swb button")].some(node=>node.textContent==="保存会话" && !node.disabled)');
        await set('帧序号（从 1 开始）',1);await button('跳转');await ready();
        assert.ok((await canvasImage())===hiddenView,'jumping to the current frame preserves hidden atoms');
        await set('原始步号','4');await button('查找');await ready();
        assert.ok((await canvasImage())===hiddenView,'looking up its step preserves hidden atoms');
        await cdp.eval(`(() => {
            const slider=document.querySelector('.swb-timeline input[type=range]');
            slider.value='2';slider.dispatchEvent(new Event('input'));
            slider.value='1';slider.dispatchEvent(new Event('change'));
        })()`);
        await ready();
        assert.ok((await canvasImage())===hiddenView,'returning the slider to the displayed frame keeps the current scene');
        await clickText('.swb [role=tab]','导出');await clickText('.swb summary','导出结构图片');
        await button('保存图片');
        await wait('PNG exported from the current frame','window.fixture.images.length===1');
        const hiddenImage=await cdp.eval('window.fixture.images.at(-1).foregroundPixels');
        assert.equal(hiddenImage,0);
        await button('撤销');
        assert.ok((await canvasImage())!==hiddenView);
        await button('保存图片');
        await wait('restored atom is included in the PNG','window.fixture.images.length===2');
        assert.ok(await cdp.eval('window.fixture.images.at(-1).foregroundPixels')>hiddenImage);

        await button('复制当前帧');
        await cdp.eval('structureSession.unmount.focusFrame({ordinal:1,step:999})');
        await wait('stale incoming step is rejected','document.querySelector(".swb-status").textContent.includes("轨迹步号已变化")');
        await ready();
        assert.ok(await cdp.eval('[...document.querySelectorAll(".swb button")].some(node=>node.textContent==="返回轨迹" && !node.hidden)'),
            'a failed link leaves the editing copy active');
        await cdp.eval('structureSession.unmount.focusFrame({ordinal:1,step:17,ionic:2})');
        await frame(2,17);
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        console.log('Fixed rotations, display undo and redo, mirror styles, and reusable presets passed');
        return;
    }

    if (process.env.RDT_RENAME_ONLY==='1') {
        const original='sample.log', existing='existing.log', next='原子模型 [final]?.log';
        const remote=name=>root+'/'+name;
        f.files.set(remote(original),'rename example');f.files.set(remote(existing),'existing contents');
        await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
        await nav('文件');
        await wait('fixture server choice','!!document.querySelector("#serverChoices button")');
        await click('#serverChoices button');await listing();
        await cdp.eval('window.prompt=()=>{throw Error("Electron does not support window.prompt");}');
        const menu=()=>cdp.eval(`(() => {
            const row=[...document.querySelectorAll('#fileList .fileName')].find(node=>node.textContent===${q(original)});
            if (!row) throw Error('Missing fixture file');
            row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
        })()`);
        const setName=name=>cdp.eval(`(() => {const input=document.querySelector('#renameEntryName');input.value=${q(name)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        const writes=()=>f.calls.filter(call=>call.action==='fileOperation');
        await menu();await click('#renameFile');
        assert.equal(await cdp.eval('document.activeElement.id'),'renameEntryName');
        assert.equal(await cdp.eval('document.activeElement.value'),original);
        assert.equal(await cdp.eval('document.activeElement.selectionEnd'),6,'the current extension stays outside the initial selection');
        assert.equal(await cdp.eval('document.querySelector("#renameEntryForm button[type=submit]").disabled'),true);
        await setName('subdir/sample.log');await click('#renameEntryForm button[type=submit]');
        await wait('slash validation is visible inside the dialog','document.querySelector("#renameEntryStatus").textContent.includes("不能包含 /")');
        await click('#cancelRenameEntry');assert.equal(writes().length,0);
        await menu();await click('#renameFile');
        await setName(existing);await click('#renameEntryForm button[type=submit]');
        await wait('name conflict stays in the form','document.querySelector("#renameEntryStatus").textContent.includes("同名文件或目录")');
        assert.equal(f.files.get(remote(existing)),'existing contents');
        assert.equal(await cdp.eval('document.querySelector("#renameEntryName").value'),existing);
        await setName(next);
        await screenshot('115-rename');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('rename dialog switches language','document.querySelector("#renameEntryForm button[type=submit]").textContent==="Confirm rename"');
        await screenshot('116-rename-en');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        f.deferRpc('fileOperation',remote(original));
        try {
            await cdp.eval('document.querySelector("#renameEntryName").focus()');
            assert.ok(await cdp.eval('document.activeElement.id==="renameEntryName" && document.activeElement.form.checkValidity()'));
            await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
            await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
            await until('rename reaches the server',()=>writes().length===2);
            await wait('while saving, rename cannot be submitted twice','document.querySelector("#renameEntryForm button[type=submit]").disabled');
        } finally {f.releaseRpc();}
        await wait('rename refreshes the original directory',`[...document.querySelectorAll('#fileList .fileName')].some(node=>node.textContent===${q(next)})`);
        assert.deepEqual(writes().at(-1).args,{server:sid,op:'rename',path:remote(original),target:remote(next)});
        assert.equal(f.calls.filter(call=>call.action==='list').at(-1).args.nocache,true);
        assert.equal(f.files.get(remote(next)),'rename example');
        assert.ok(!f.files.has(remote(original)));
        assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
        console.log('Context-menu rename, validation, cancellation, conflict retry, Enter, and refreshed listing passed');
        return;
    }

    async function verifyDepthOfField() {
        const result=await cdp.eval(`(async () => {
            const {mountViewport}=await import('/structure/visual/viewport.mjs');
            const canvas=document.createElement('canvas');
            Object.assign(canvas.style,{position:'fixed',left:'-800px',top:'0',width:'600px',height:'400px'});
            document.body.append(canvas);
            const viewport=mountViewport(canvas,{}), context=canvas.getContext('2d');
            const atoms=[[-7,-4,5],[-1,-4,5],[1,4,-5],[7,4,-5]].map((position,i)=>({position,element:i<2?'O':'Si',id:i+1}));
            const model={atoms};
            const settings={background:'#000000',projection:'orthographic',angstrom:true,size:3.7,
                styles:new Map([['O',{color:'#ff0000'}],['Si',{color:'#0077ff'}]]),
                bonds:[{i:0,j:1,shift:[0,0,0]},{i:2,j:3,shift:[0,0,0]}],
                bondStyle:{scheme:'uniform',color:'#00ff00',width:3},lighting:{material:'flat',depthBlur:0}};
            const paint=async (depthBlur,depthSlope=1)=>{
                viewport.update(model,-1,[],{...settings,lighting:{...settings.lighting,depthBlur,depthSlope}});
                await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            };
            const pixel=(x,y)=>Array.from(context.getImageData(Math.round(x*canvas.width/600),Math.round(y*canvas.height/400),1,1).data);
            const counts=(x,y,channel)=>Array.from({length:75},(_,i)=>pixel(x,y+i-37)[channel]).filter(n=>n>14).length;
            const profile=()=>({front:counts(199,258,0),frontBond:counts(242,258,1),
                rear:counts(401,142,2),rearBond:counts(358,142,1),rearCenter:pixel(401,142)[2]});
            const put=context.constructor.prototype.putImageData;
            try {
                viewport.setCamera({yaw:0,pitch:0,zoom:1,panX:0,panY:0,extent:10,center:[0,0,0]});
                await paint(0);const sharp=profile();
                await paint(.7,.25);const gradual=profile();
                await paint(.7);const focused=profile();
                const png=await viewport.capture({format:'png',transparent:true,scale:1});
                const bitmap=await createImageBitmap(png);
                const exported=new OffscreenCanvas(600,400).getContext('2d');
                exported.drawImage(bitmap,0,0);bitmap.close();
                const exportedEdge=exported.getImageData(358,150,1,1).data[3];
                context.constructor.prototype.putImageData=function(){throw Error('Use viewport fallback');};
                await paint(0);const fallbackSharp=profile();
                await paint(.7,.25);const fallbackGradual=profile();
                await paint(.7);const fallbackFocus=profile();
                return {sharp,gradual,focused,fallbackSharp,fallbackGradual,fallbackFocus,exportedEdge};
            } finally {context.constructor.prototype.putImageData=put;viewport.dispose();canvas.remove();}
        })()`);
        for (const [sharp,focused] of [[result.sharp,result.focused],[result.fallbackSharp,result.fallbackFocus]]) {
            assert.equal(focused.front,sharp.front,'the close atom retains a crisp edge');
            assert.equal(focused.frontBond,sharp.frontBond,'the close bond retains a crisp edge');
            assert.ok(focused.rear>sharp.rear && focused.rearCenter>160,'the distant atom spreads without an overall opacity factor: '+JSON.stringify({sharp,focused}));
            assert.ok(focused.rearBond>sharp.rearBond,'the distant bond spreads beyond its original edge: '+JSON.stringify({sharp,focused}));
        }
        for (const [gradual,focused] of [[result.gradual,result.focused],[result.fallbackGradual,result.fallbackFocus]]) {
            assert.equal(gradual.front,focused.front);
            assert.equal(gradual.frontBond,focused.frontBond);
            assert.ok(gradual.rear<focused.rear && gradual.rearBond<focused.rearBond,JSON.stringify({gradual,focused}));
        }
        assert.ok(result.exportedEdge>0 && result.exportedEdge<255,'transparent PNG includes the defocused bond edge');
    }

    if (process.env.RDT_DEPTH_ONLY==='1') {
        await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
        await verifyDepthOfField();
        if (screenshotDir) {
            f.files.set(overlapPath,'4\nLattice="26 0 0 0 26 0 0 0 26" pbc="F F F" Properties=species:S:1:pos:R:3\nO 3 4 16\nO 10 4 16\nSi 14 14 5\nSi 21 14 5\n');
            await nav('文件');
            await wait('fixture server choice','!!document.querySelector("#serverChoices button")');
            await click('#serverChoices button');await listing();
            await cdp.eval(`openStructure(${q(sid)},${q(overlapPath)},"extxyz")`);
            await wait('four atoms open for the depth-of-field example','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
            await cdp.eval(`document.querySelector('.swb-appearance').open=true`);
            await set('从哪边看','2');await cdp.eval('document.querySelector("[data-apply-view]").click()');await set('投影','orthographic');
            await cdp.eval(`if (${field('显示晶胞')}.checked) ${field('显示晶胞')}.click()`);
            await set('全部原子大小 (%)',280);await set('统一成键截断',7.1);await button('应用统一截断');
            await button('撤销');await button('重做');
            await set('键宽度 (%)',215);await set('景深模糊 (%)',56);await button('适应窗口');await button('＋');
            await clickText('.swb summary','材质与光照');
            await set('景深模糊斜率 (%)',175);
            const slopeImage=await canvasImage();
            await button('撤销');assert.equal(await cdp.eval(field('景深模糊斜率 (%)')+'.valueAsNumber'),100);
            await button('重做');assert.equal(await cdp.eval(field('景深模糊斜率 (%)')+'.valueAsNumber'),175);
            assert.equal(await canvasImage(),slopeImage);
            await screenshot('145-depth-slope','.swb-surface-controls',true);
            await screenshot('113-depth-of-field','.swb-studio-lens',true);
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('depth control switches to English','document.querySelector(".swb-surface-controls[open] .swb-studio-lens")?.innerText.includes("Blur slope (%)")');
            await screenshot('146-depth-slope-en','.swb-surface-controls',true);
            await screenshot('114-depth-of-field-en','.swb-studio-lens',true);
        }
        console.log('Depth-of-field coverage passed on both viewport renderers and in PNG export');
        return;
    }

    async function exerciseSurface() {
        await listing(); await clickText('#fileList .open .fileName','SrTiO3.vasp');
        await wait('fresh crystal opens for modeling','document.querySelector(".swb-frame-label")?.textContent.includes("5 个原子")');
        await clickText('.swb summary','晶面建模与矩阵超胞');
        await set('切面 h',1); await set('切面 k',1); await set('切面 l',1);
        await set('重复层数（晶面周期）',2); await set('总真空厚度 (Å)',10);
        const originalSlabView=await canvasImage();
        await button('推荐层间位置');
        await click('.swb-slab-candidates summary');
        await wait('the suggested cut is selected in the candidate list','!!document.querySelector(".swb-slab-option-list button[aria-pressed=true] .swb-slab-recommended")');
        await wait('candidate has a combined side view before 3D preview','!document.querySelector(".swb-slab-profile").hidden && document.querySelector(".swb-slab-profile").textContent.includes("切面两侧层间距")');
        assert.match(await cdp.eval('document.querySelector(".swb-slab-profile").textContent'),/下方真空 5 Å.*上方真空 5 Å.*下表面.*上表面/);
        assert.equal(await cdp.eval(field('锁定侧视比例')+'.checked'),true);
        await screenshot('143-slab-candidate-profile','[data-work-panel="slab"]',true);
        const selectedCut=await cdp.eval(field('切面偏移（0–1）')+'.valueAsNumber');
        assert.ok(selectedCut>=0 && selectedCut<1);
        const recommendedSlabView=await canvasImage();
        assert.notEqual(recommendedSlabView,originalSlabView,'the cut is drawn on the original cell');
        assert.equal(await cdp.eval('document.querySelector(".swb-edit-review").hidden'),true,'the cut overlay has no structural edit to apply');
        await set('切面偏移（0–1）',(selectedCut+.12)%1);
        assert.notEqual(await canvasImage(),recommendedSlabView,'moving the cut offset moves the plane on the canvas');
        await button('推荐层间位置');
        await screenshot('109-cut-plane','.swb-slab-candidates',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('the crystal cutting controls switch language','(() => {const text=document.querySelector(".swb-slab-option-list button[aria-pressed=true]")?.innerText;return text?.includes("Widest layer gap") && text.includes("Lower surface") && text.includes("layer gap");})()');
        await screenshot('110-cut-plane-en','.swb-slab-candidates',true);
        await screenshot('144-slab-candidate-profile-en','[data-work-panel="slab"]',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await button('预览 slab');
        await wait('surface profile shows centered vacuum and selected termination','document.querySelector(".swb-slab-profile").textContent.includes("下方真空 5 Å") && document.querySelector(".swb-slab-profile").textContent.includes("上方真空 5 Å") && !!document.querySelector(".swb-slab-candidates button[aria-pressed=true]")');
        await set('真空层位置','lower');await button('预览 slab');
        await wait('lower-only vacuum appears in side profile','document.querySelector(".swb-slab-profile").textContent.includes("下方真空 10 Å") && document.querySelector(".swb-slab-profile").textContent.includes("上方真空 0 Å")');
        await set('真空层位置','upper');await button('预览 slab');
        await wait('upper-only vacuum appears in side profile','document.querySelector(".swb-slab-profile").textContent.includes("下方真空 0 Å") && document.querySelector(".swb-slab-profile").textContent.includes("上方真空 10 Å")');
        await screenshot('111-slab-vacuum','.swb-slab-profile',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        // Other tools share the surface builder's styling. Check the visible slab control, not a hidden panel or an unselected option.
        const checkVacuum = (label,below,above) => wait('vacuum placement switches language: '+label, `(() => {
            const panel=document.querySelector('[data-work-panel="slab"]');
            const side=panel?.querySelector('.swb-slab-stage select:has(option[value="upper"])');
            const profile=panel?.querySelector('.swb-slab-profile');
            return side?.getClientRects().length && side.value==='upper' &&
                side.selectedOptions[0]?.textContent===${JSON.stringify(label)} && profile?.getClientRects().length &&
                profile.innerText.includes(${JSON.stringify(below)}) && profile.innerText.includes(${JSON.stringify(above)});
        })()`);
        await checkVacuum('Above only (+c)','Lower vacuum 0 Å','Upper vacuum 10 Å');
        await screenshot('112-slab-vacuum-en','.swb-slab-profile',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await checkVacuum('仅上方（+c）','下方真空 0 Å','上方真空 10 Å');
        await wait('slab preview contains surface composition and vacuum','document.querySelector(".swb-edit-review").textContent.includes("真空间隔 10 Å") && document.querySelector(".swb-edit-review").textContent.includes("下表面")');
        await button('应用修改');
        await wait('slab has doubled atom count','document.querySelector(".swb-frame-label").textContent.includes("10 个原子")');
        await set('格式','extxyz'); await button('导出');
        await wait('slab exported with a nonperiodic surface normal','window.fixture.saves.at(-1)?.text.includes(\'pbc="T T F"\')');
        const modeledSlab = (await saves()).at(-1).text;
        assert.equal(modeledSlab.split('\n')[0],'10');
        const gaps=await cdp.eval(`(async ()=>{
            const {parseStructure}=await import('/structure/index.mjs');
            const {coordinateTransform}=await import('/structure/geometry-edit.mjs');
            const frame=parseStructure(${q(modeledSlab)},'extxyz').getFrame(0);
            const transform=coordinateTransform(frame.cell,frame.origin);
            const height=Math.hypot(...frame.cell[2]);
            const z=frame.atoms.map(atom=>transform.toFractional(atom.position)[2]*height);
            return [Math.min(...z),height-Math.max(...z)].map(n=>Number(n.toFixed(5)));
        })()`);
        assert.deepEqual(gaps,[0,10],'one-sided vacuum is encoded in the exported cell and positions');
        await button('撤销');
        await set('构建方式','matrix');
        await set('a′ 中的 b',1); await set('b′ 中的 a',-1);
        await button('预览矩阵超胞');
        await screenshot("31-matrix-supercell", ".swb-edit-review", true);
        await wait('non-diagonal matrix preview doubles cell volume','document.querySelector(".swb-edit-review").textContent.includes("行列式 2") && document.querySelector(".swb-edit-review").textContent.includes("×2") && document.querySelector(".swb-edit-review").textContent.includes("保留固定约束")');
        await button('应用修改');
        await wait('matrix supercell has doubled atom count','document.querySelector(".swb-frame-label").textContent.includes("10 个原子")');
        await button('关闭工作台');
        console.log('PASS: selectable Miller terminations, side profile and real surface PBC, undo and non-diagonal matrix preview');
    }

    if (process.env.RDT_SURFACE_ONLY === '1') {
        await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
        await nav('文件');
        await wait('fixture server choice','!!document.querySelector("#serverChoices button")');
        await click('#serverChoices button');
        await exerciseSurface();
        assert.deepEqual(cdp.errors,[]);
        assert.deepEqual(f.unexpected,[]);
        return;
    }

    if (process.env.RDT_DOPING_ONLY === '1') {
        const header=['Synthetic Si · FCC sites','1','4 0 0','0 4 0','0 0 4'];
        const sites=['0 0 0 F T T','.5 .5 0 F T T','0 .5 .5 F T T','.5 0 .5 F T T'];
        const poscar=(species,counts)=>[...header,species,counts,'Selective dynamics','Direct',...sites,''].join('\n');
        const original=poscar('Si','4');
        f.files.set(dopingPath,original);
        const panel='.swb-doping';
        const fieldIn=label=>`[...document.querySelectorAll('${panel} label')].find(node=>node.firstElementChild.textContent===${q(label)})?.control`;
        const value=(label,value)=>cdp.eval(`(() => { const node=${fieldIn(label)}; node.value=${q(String(value))};
            node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));})()`);
        const showDoping=async()=>{
            await clickText('.swb [role=tab]','编辑');
            await click('[data-work-tool=doping]');
            await wait('doping panel is on screen','document.querySelector(".swb-doping.is-current-task")?.getBoundingClientRect().height>0');
        };
        const run=async()=>{await showDoping();await clickText(panel+' button','生成掺杂预览');};
        const preview=()=>wait('doping preview is visible','document.querySelector(".swb-edit-review:not([hidden])")?.textContent.includes("Si → Ge")');
        const closePreview=()=>clickText('.swb-edit-review button','取消预览');
        const variants=n=>wait(`there are ${n} variants`,`${fieldIn('掺杂方案')}?.options.length===${n} && !document.querySelector('${panel} .swb-doping-results').hidden`);
        const holdWorker=action=>cdp.eval(`(() => {
            const post=Worker.prototype.postMessage;
            Worker.prototype.postMessage=function(message,...args) {
                if (message.action!==${q(action)}) return post.call(this,message,...args);
                Worker.prototype.postMessage=post;
                window.fixture.releaseDoping=()=>{
                    delete window.fixture.releaseDoping;
                    post.call(this,message,...args);
                };
            };
        })()`);
        const releaseWorker=()=>cdp.eval('window.fixture.releaseDoping()');
        await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
        await nav('文件');
        await wait('fixture server choice','!!document.querySelector("#serverChoices button")');
        await click('#serverChoices button'); await listing();
        await cdp.eval('localStorage.setItem("rdt.structure.appearance",JSON.stringify({atomOpacity:.4,bond:{opacity:.5}}))');
        await clickText('#fileList .open .fileName','doping.vasp');
        await wait('doping template opens','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
        assert.equal(await cdp.eval(field('原子不透明度 (%)')+'.valueAsNumber'),100);
        assert.equal(await cdp.eval(field('键不透明度 (%)')+'.valueAsNumber'),100);
        await click('[data-work-tool=atoms]');
        assert.ok(await cdp.eval('document.querySelector("[data-work-panel=atoms] .swb-opacity-editor").getBoundingClientRect().height>0'));
        await click('.swb-element-colors summary');
        const channels=labels=>cdp.eval(`[${labels.map(label=>field(label)+'.valueAsNumber').join(',')}]`);
        await set('色相 (°)',120); await set('饱和度 (%)',100); await set('亮度 (%)',50);
        assert.equal(await cdp.eval(field('颜色选择器')+'.value'),'#00ff00');
        assert.deepEqual(await channels(['R','G','B']),[0,255,0]);
        await set('R',255);await set('G',0);
        assert.deepEqual(await channels(['色相 (°)','饱和度 (%)','亮度 (%)']),[0,100,50]);
        assert.ok(await cdp.eval('document.querySelector(".swb-color-palette button").getBoundingClientRect().width')>=16);
        await click('.swb-color-palette button[aria-label="#345fe4"]');
        assert.deepEqual(await channels(['R','G','B']),[52,95,228]);
        assert.deepEqual(await channels(['色相 (°)','饱和度 (%)','亮度 (%)']),[225.341,76.522,54.902]);
        await set('颜色选择器','#f0c8a0');
        assert.deepEqual(await channels(['R','G','B']),[240,200,160]);
        await click('[data-work-tool=material]');
        await set('表面材质','ceramic');
        const opaque=await canvasImage();
        await set('景深模糊 (%)',85);
        assert.ok((await canvasImage())!==opaque,'depth of field changes the distant surfaces');
        await set('景深模糊 (%)',0);
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:1260,height:590,deviceScaleFactor:1,mobile:false});
        await canvasImage();
        const sceneSize=()=>cdp.eval(`(() => {const r=document.querySelector('.swb-canvas').getBoundingClientRect(); return [r.width,r.height,r.top];})()`);
        const initialSize=await sceneSize();
        await cdp.eval(`[...document.querySelectorAll('.swb-tool-group[aria-labelledby]:not([hidden]) details')].forEach(node=>node.open=true)`);
        await wait('short viewport scrolls inside the inspector','document.querySelector(".swb-inspector").scrollHeight>document.querySelector(".swb-inspector").clientHeight');
        const layout=await cdp.eval(`(() => {
            const view=document.querySelector('.swb-view').getBoundingClientRect();
            const tools=document.querySelector('.swb-inspector-shell').getBoundingClientRect();
            return {difference:Math.abs(view.bottom-tools.bottom),viewWidth:view.width,toolWidth:tools.width};
        })()`);
        assert.ok(layout.difference<1 && layout.viewWidth>layout.toolWidth+120,'tools stay narrow and finish at the same height as the structure area');
        await cdp.eval('document.querySelector(".swb-inspector").scrollTop=300');
        assert.deepEqual(await sceneSize(),initialSize,'inspector scrolling keeps the canvas stationary');
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await chooseAtom();
        const selectedOpacity=await canvasImage();
        await clickText('.swb [role=tab]','显示');
        await click('[data-work-tool=atoms]');
        const singleAtom='[data-work-panel=atoms].is-current-task .swb-opacity-editor';
        await wait('selected atom can be styled',`(() => {
            const apply=document.querySelector('${singleAtom} button[type=submit]');
            return apply && !apply.disabled && apply.getBoundingClientRect().width>0;
        })()`);
        await cdp.eval(`document.querySelector('${singleAtom} input').value='35'`);
        await clickText(singleAtom+' button','应用不透明度');
        assert.notEqual(await canvasImage(),selectedOpacity,'individual opacity reaches the current canvas');
        await cdp.eval('document.querySelector(".swb-element-colors").open=true');
        await screenshot('107-atom-bond-appearance','.swb-appearance',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('appearance translates in place','document.querySelector(".swb-appearance > summary").textContent.includes("Atom and bond appearance")');
        await screenshot('108-atom-bond-appearance-en','.swb-appearance',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await clickText(singleAtom+' button','沿用总体设置');
        await clickText('.swb [role=tab]','编辑');
        await click('[data-work-tool=doping]');
        await wait('doping controls visible','document.querySelector(".swb-doping.is-current-task")?.getBoundingClientRect().height>0');
        await wait('host selector populates on demand',`${fieldIn('待替换元素')}?.value==='Si'`);
        await value('掺杂方式','manual');await value('掺杂元素','si');
        await run();
        await wait('equal species are rejected','document.querySelector(".swb-doping .swb-measure").textContent.includes("不同")');
        await value('掺杂元素','Ge');
        await holdWorker('doping');await run();
        await wait('doping request is held','!!window.fixture.releaseDoping');
        await set('原子序号（从 1 开始）',3);await button('选择');
        await releaseWorker();
        await wait('stale generation settles',`document.querySelector('${panel} .swb-msd-progress').hidden`);
        assert.ok(await cdp.eval(`document.querySelector('${panel} .swb-doping-results').hidden`),
            'changing the selected host sites discards an in-flight preview');
        await chooseAtom();
        const before=await canvasImage();
        await run();await preview();
        assert.notEqual(await canvasImage(),before,'doping preview changes the scene');
        await closePreview();
        assert.equal(await canvasImage(),before,'cancelling the preview restores the scene and camera');
        await clickText(panel+' button','在画布预览');await preview();
        await clickText('.swb-edit-review button','应用修改');
        const hasDopant='document.querySelector(".swb-legend")?.textContent.includes("Ge")';
        await wait('applying doping changes the element legend',hasDopant);
        await button('撤销');await wait('undo restores original composition','!('+hasDopant+')');
        await button('重做');await wait('redo reapplies doping',hasDopant);
        await button('撤销');
        await value('掺杂方式','auto');
        await value('生成方案数',6);
        await cdp.eval('document.querySelector(".swb-doping .swb-advanced-controls").open=true');
        await cdp.eval(`${fieldIn('晶体对称去重')}.click()`);
        await value('替换位点数',2);
        await screenshot('102-doping-controls',panel,true);
        await run();await variants(6);await preview();
        await clickText('.swb-edit-review button','应用修改');
        await set('掺杂方案滑条',3);await preview();
        assert.equal(await cdp.eval(fieldIn('掺杂方案')+'.value'),'2');
        await clickText('.swb-edit-review button','应用修改');
        assert.match(await cdp.eval('document.querySelector(".swb-legend-list").textContent'),/Ge\s*×\s*2/,
            'applying a second variant uses the original template without retaining the first substitutions');
        await button('撤销');await button('撤销');
        await showDoping();
        await set('掺杂方案滑条',2);await preview();
        await value('掺杂方案',1);
        await value('起始编号',7);await value('方案文件名前缀','variants');
        await holdWorker('packDoping');
        await clickText(panel+' button','导出方案 ZIP');
        await wait('archive packing runs in the worker','!!window.fixture.releaseDoping');
        await screenshot('105-doping-archive-progress',panel+' .swb-doping-results',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('packing status translates in place',`document.querySelector('${panel} .swb-doping-results').textContent.includes('Packing doping variants')`);
        await screenshot('106-doping-archive-progress-en',panel+' .swb-doping-results',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await clickText(panel+' button','取消打包');
        await releaseWorker();
        await wait('late archive data is discarded',`document.querySelector('${panel} .swb-doping-results').textContent.includes('已取消打包。')`);
        assert.equal(await cdp.eval('window.fixture.archives.length'),0,'cancelling packing leaves the native save dialog closed');
        assert.ok(await cdp.eval(`Object.keys(localStorage).filter(key=>key.startsWith('rdt.structure.job.'))
            .map(key=>JSON.parse(localStorage.getItem(key))).some(job=>job.kind==='掺杂方案打包' && job.status==='cancelled')`),
            'the task ledger records cancelled packing even if the worker returns bytes');
        await variants(6);
        await require('./modeling-save-receipts.cjs')(cdp,panel,'[data-action=export-doping]');
        await clickText(panel+' button','导出方案 ZIP');
        await wait('doping ZIP is saved by the native bridge','window.fixture.archives.length===1');
        const archive=await cdp.eval('window.fixture.archives.at(-1)');
        assert.equal(archive.name,'variants-doping.zip');
        assert.match(archive.text,/variants-7\.vasp/);
        assert.match(archive.text,/variants-12\.vasp/);
        assert.match(archive.text,/manifest\.tsv/);
        assert.match(archive.text,/F T T/);
        assert.match(archive.text,/parent_atom_ids_json/);
        await showDoping();
        await screenshot('103-doping-preview',panel+' .swb-doping-results',true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('doping controls switch to English','document.querySelector(".swb-doping > summary")?.textContent.includes("Substitutional doping")');
        await wait('the concentration readout translates in place','document.querySelector(".swb-edit-review").textContent.includes("host sites")');
        await screenshot('104-doping-preview-en',panel+' .swb-doping-results',true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await closePreview();
        await value('替换位点数',1);
        await value('生成方案数',10);
        const reference=poscar('Ge Si','1 3');
        await cdp.eval(`(() => { const dt=new DataTransfer();dt.items.add(new File([${q(reference)}],'prior.vasp'));
            const node=${fieldIn('排除已有结构（本机文件）')};node.files=dt.files;node.dispatchEvent(new Event('change',{bubbles:true}));})()`);
        await run();await variants(3);await preview();await closePreview();
        await cdp.eval(`${fieldIn('晶体对称去重')}.click()`);
        await run();await wait('symmetry and prior structures exclude every duplicate',
            'document.querySelector(".swb-doping .swb-measure").textContent.includes("生成 0 / 10 个方案")');
        await wait('symmetry shortfall explains why fewer variants exist',
            'document.querySelector(".swb-doping-shortfall strong")?.textContent.includes("按晶体对称性合并等价分布")');
        assert.equal(f.files.get(dopingPath),original);
        await cdp.eval(`(() => { const node=${fieldIn('排除已有结构（本机文件）')};node.value='';
            node.dispatchEvent(new Event('change',{bubbles:true}));})()`);
        await run();await variants(1);await preview();
        await holdWorker('packDoping');
        await clickText(panel+' button','导出方案 ZIP');
        await wait('packing remains pending at workbench close','!!window.fixture.releaseDoping');
        await cdp.eval('leaveStructure()');
        await wait('doping worker released','window.fixture.activeWorkers===0');
        assert.equal(await cdp.eval('window.fixture.archives.length'),1,'closing the workbench never starts an obsolete save dialog');
        assert.deepEqual(cdp.errors,[]);
        assert.deepEqual(f.unexpected,[]);
        console.log('Doping selection invalidation, undo/redo, cancellable ZIP, and symmetry/reference exclusions passed');
        return;
    }

    if (process.env.RDT_LAMMPS_ONLY === '1') {
        f.files.set(lammpsLog,lammpsTranscript);
        f.files.set(lammpsDump,lammpsSnapshots);
        f.files.set(renamedDump,lammpsSnapshots.replaceAll('ITEM: ATOMS id type element x y z ','ITEM: ATOMS tag type element Xpos Ypos Zpos '));
        f.files.set(lammpsNoTime,lammpsSnapshots.replace(/ITEM: TIME\n[^\n]*\n/g,''));
        const control = name => '[data-la="'+name+'"]';
        const controlExpr = name => 'document.querySelector('+q(control(name))+')';
        const enter = (selector,value,event='change') => cdp.eval(`(() => {
            const el=document.querySelector(${q(selector)}); el.value=${q(String(value))};
            el.dispatchEvent(new Event(${q(event)},{bubbles:true}));
        })()`);
        const change = (name,value) => enter(control(name),value);
        const fieldIn=(panel,label)=>`[...document.querySelectorAll(${q(panel+' label')})].find(node=>node.firstElementChild?.textContent===${q(label)})?.control`;
        const useField=(panel,label,value)=>cdp.eval(`(() => {
            const node=${fieldIn(panel,label)}; if (!node) throw Error('Missing field '+${q(label)});
            node.value=${q(String(value))};node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
        })()`);
        const propertyPanel='.swb-lammps-properties';
        const propertyField=(label,value)=>useField(propertyPanel,label,value);
        const calculateNativeMsd = async () => {
            await cdp.eval(`(() => {
                const el=[...document.querySelectorAll('.swb-msd label')].find(node=>node.firstElementChild?.textContent==='结束帧').control;
                el.value='2';el.dispatchEvent(new Event('change',{bubbles:true}));
            })()`);
            await button('计算 MSD');
            await wait('MSD completes with native timestamps','document.querySelector(".swb-msd-status")?.textContent.includes("1 条曲线")');
            await clickText('.swb-msd button','导出 DAT');
            return (await saves()).at(-1).text;
        };
        const openLog = async () => {
            await listing();
            await cdp.eval(`[...document.querySelectorAll('#fileList .file')].find(row=>row.querySelector('.fileName').textContent==='production.stdout').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);
            await click('#lammpsFile');
            await wait('both thermo segments',controlExpr('segment')+'?.options.length===2');
        };
        const associate = async name => {
            await click(control('choose-structure'));
            await wait('LAMMPS file chooser','!!document.querySelector("#lamFileName")');
            await enter('#lamFileName',name,'input');
            await click('#lamFileOk');
        };
        await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
        await nav('文件');
        await wait('fixture server choice','!!document.querySelector("#serverChoices button")');
        await click('#serverChoices button');
        await openLog();
        assert.equal(await cdp.eval(controlExpr('x-axis')+'.value'),'time');
        assert.equal(await cdp.eval(controlExpr('record')+'.max'),'4');
        await change('y-axis',4);
        await click(control('export'));
        const file = (await saves()).at(-1);
        assert.equal(file.name,'production.stdout-segment-1.dat');
        assert.match(file.text,/\bTime\tPress\n/);
        assert.match(file.text,/\bps\tbar\n/);
        assert.doesNotMatch(file.text,/301\.6/,'the current curve export excludes other properties');
        await associate('dump.production');
        await wait('dump indexing finished',controlExpr('structure-segment')+'?.options.length===3');
        assert.equal(await cdp.eval(controlExpr('open-frame')+'.disabled'),true,'restarts require a segment choice');
        await change('structure-segment',0);
        await checkLinkedInset('.la-card',3,2,'LAMMPS · 100');
        await cdp.eval(`(() => {
            const post=Worker.prototype.postMessage;
            Worker.prototype.postMessage=function(message,...args) {
                if (message.action!=='lammpsMatch' || message.record.step!==100) return post.call(this,message,...args);
                Worker.prototype.postMessage=post;
                window.fixture.releaseLammpsMatch=()=>new Promise(resolve=>{
                    const done=event=>{if (event.data.id===message.id) {this.removeEventListener('message',done);resolve();}};
                    this.addEventListener('message',done);
                    post.call(this,message,...args);
                });
            };
        })()`);
        await change('record',2);
        assert.equal(await cdp.eval(controlExpr('open-frame')+'.disabled'),true,'changing records clears the previous match');
        await change('record',3);
        await wait('a log-only step has no exact frame',controlExpr('open-nearest')+'?.textContent.includes("100")');
        await cdp.eval('window.fixture.releaseLammpsMatch()');
        assert.equal(await cdp.eval(controlExpr('open-frame')+'.disabled'),true);
        await change('segment',1);
        assert.equal(await cdp.eval(controlExpr('record')+'.max'),'2','unterminated thermo row remains outside the analysis');
        await change('structure-segment',0);
        await wait('contradicting times block a same-step match',controlExpr('match-status')+'?.textContent.includes("不一致")');
        await change('structure-segment',1);
        await change('record',2);
        f.files.set(lammpsLog,lammpsTranscript+'1 -12.6 2.1\n');
        await click(control('refresh-log'));
        await wait('refresh completes the previous text row',controlExpr('record')+'?.max==="3"');
        assert.equal(await cdp.eval(controlExpr('record')+'.value'),'2','refresh retains the selected record');
        assert.equal(await cdp.eval(controlExpr('structure-segment')+'.value'),'1','refresh retains the selected dump segment');
        await change('segment',0);
        assert.equal(await cdp.eval(controlExpr('structure-segment')+'.value'),'0','the first run remembers its own trajectory binding');
        await change('record',2);
        await wait('rounded thermo clock matches the exact dump step',controlExpr('open-frame')+'?.disabled===false');
        f.deferRpc('structureStat',lammpsDump);
        try {
            await click(control('refresh-dump'));
            await wait('reading exposes a cancel button','!!'+controlExpr('cancel-read'));
            await click(control('cancel-read'));
            await wait('cancel retained the prior trajectory',controlExpr('open-frame')+'?.disabled===false');
        } finally {f.releaseRpc();}
        await screenshot('89-lammps-analysis',null,true);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('language switches without clearing the match',controlExpr('open-frame')+'?.textContent==="Open matched frame" && '+controlExpr('record')+'?.value==="2"');
        await screenshot('90-lammps-analysis-en',null,true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await click(control('open-frame'));
        await wait('matched LAMMPS workbench frame','document.querySelector(".swb-frame-label")?.textContent.includes("第 2 / 4 帧 · 原始步号 100")');
        await chooseAtom();
        await wait('selected atom shows charge','document.querySelector(".swb")?.textContent.includes("-0.25")');
        await screenshot('91-lammps-frame',null,true);
        const native=await calculateNativeMsd();
        assert.match(native,/LAMMPS dump ITEM: TIME/);
        assert.ok(Math.abs(Number(native.trim().split('\n').at(-1).split('\t')[0])-123.456789023)<1e-8);
        await cdp.eval('document.querySelector(".swb-msd").open=true');
        await clickText('.swb-msd button','查看曲线');
        await wait('MSD plot is visible','document.querySelector(".swb-msd-dialog").open && document.querySelector(".swb-msd .swb-msd-chart").clientWidth>0');
        await screenshot('93-lammps-msd-time',null,true);
        await cdp.eval('document.querySelector(".swb-msd dialog").close()');
        await click(propertyPanel+' > summary');
        await wait('property panel chooses current restart segment',`${fieldIn(propertyPanel,'结束帧')}?.value==='2'`);
        await propertyField('属性列','column:fx');
        await clickText(propertyPanel+' button','使用当前选中原子');
        assert.equal(await cdp.eval(fieldIn(propertyPanel,'编号或类型标签')+'.value'),'1');
        await clickText(propertyPanel+' button','计算属性曲线');
        await wait('ID curve completes',`document.querySelector(${q(propertyPanel+' dialog')})?.open`);
        await clickText(propertyPanel+' button','导出属性 DAT');
        const atomData=(await saves()).at(-1);
        assert.equal(atomData.name,'dump-lammps-atom-properties.dat');
        assert.match(atomData.text,/x_source=dump; x_unit=fs; value_unit=eV\/Å/);
        assert.match(atomData.text,/^1\t0\t0\t0\.1\t1\t1$/m);
        await clickText(propertyPanel+' button','关闭属性曲线');
        await propertyField('属性列','column:c_load[1]');
        await propertyField('分组依据','type');
        await clickText(propertyPanel+' button','填入当前帧分组');
        assert.equal(await cdp.eval(fieldIn(propertyPanel,'编号或类型标签')+'.value'),'1, 2');
        await screenshot('94-lammps-atom-property-settings',propertyPanel,true);
        await clickText(propertyPanel+' button','计算属性曲线');
        await wait('curves display type and coverage',`document.querySelector(${q(propertyPanel+' dialog[open]')})?.textContent.includes('属性表头覆盖 2 / 2 帧')`);
        await cdp.eval(`(() => {
            const canvas=document.querySelector(${q(propertyPanel+' canvas')});
            const bounds=canvas.getBoundingClientRect();
            canvas.dispatchEvent(new MouseEvent('click',{clientX:bounds.left+bounds.width*.38,clientY:bounds.top+bounds.height*.4}));
        })()`);
        await wait('property chart reads out an individual sampled frame',
            `document.querySelector(${q(propertyPanel+' .swb-fit-result')})?.textContent.includes('帧 1 · Step 0')`);
        await screenshot('95-lammps-atom-property-chart',null,true);
        await cdp.eval(`document.querySelectorAll(${q(propertyPanel+' .swb-msd-selection input')})[1].click()`);
        await clickText(propertyPanel+' button','导出属性 DAT');
        assert.match((await saves()).at(-1).text,/type:1\ttype:1:n_valid/);
        assert.doesNotMatch((await saves()).at(-1).text,/type:2/);
        await cdp.eval(`document.querySelectorAll(${q(propertyPanel+' .swb-msd-selection input')})[1].click()`);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('property chart translates in place','document.querySelector(".swb-lammps-properties dialog h3")?.textContent==="LAMMPS per-atom property curves"');
        await screenshot('96-lammps-atom-property-chart-en',null,true);
        await clickText(propertyPanel+' button','Close property curves');
        await screenshot('98-lammps-atom-property-settings-en',propertyPanel,true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await click(propertyPanel+' > summary');
        await click('.swb-rdf > summary');
        await useField('.swb-rdf','分组依据','type');
        await useField('.swb-rdf','RDF 结束帧',2);
        await clickText('.swb-rdf button','使用当前类型');
        await clickText('.swb-rdf button','计算 RDF');
        await wait('typed RDF curves are shown','document.querySelector(".swb-rdf dialog[open]")?.textContent.includes("1 / 2")');
        await screenshot('97-lammps-type-rdf',null,true);
        await clickText('.swb-rdf button','导出配位统计 DAT');
        assert.match((await saves()).at(-1).text,/Pair basis: LAMMPS atom type/);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('typed RDF chart switches labels in place',
            'document.querySelector(".swb-rdf dialog[open] .swb-hint")!==null && document.querySelector(".swb-rdf dialog[open]")?.textContent.includes("Mean coordination number")');
        await screenshot('99-lammps-type-rdf-en',null,true);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await clickText('.swb-rdf button','关闭 RDF 图表');
        await click('.swb-rdf > summary');
        await cdp.eval(`(() => {
            ${fieldIn('.swb-msd','整体')}.click();
            ${fieldIn('.swb-msd','按类型')}.click();
            ${fieldIn('.swb-msd','按分子')}.click();
        })()`);
        await useField('.swb-msd','类型筛选','1');
        await useField('.swb-msd','分子 ID 筛选','3');
        await button('计算 MSD');
        await wait('MSD shows the selected type and a molecule',
            'document.querySelector(".swb-msd-status")?.textContent.includes("2 条曲线")');
        await clickText('.swb-msd button','导出 DAT');
        assert.match((await saves()).at(-1).text,/type_1_total_A2\tmolecule_3_total_A2/);
        await button('查看此帧 LAMMPS 日志');
        await wait('structure returns to the exact log record',controlExpr('match-status')+'?.textContent.includes("步号 100") && '+controlExpr('record')+'?.value==="2"');
        await associate('dump.renamed');
        await wait('renamed coordinates offer a schema mapping','!!document.querySelector("#lamDumpMap")');
        for (const [index,value] of [[1,'Xpos'],[2,'Ypos'],[3,'Zpos'],[4,'tag']]) {
            await enter('#lamDumpMap label:nth-child('+(index+1)+') select',value);
        }
        await screenshot('92-lammps-column-mapping',null,true);
        await click('#lamDumpApply');
        await wait('mapped coordinates are indexed','document.querySelector(".la-structure .la-path")?.textContent==="dump.renamed"');
        await change('structure-segment',0);
        await wait('mapping retains exact frame matching',controlExpr('open-frame')+'?.disabled===false');
        await associate('dump.without-time');
        await wait('dump without TIME is available','document.querySelector(".la-structure .la-path")?.textContent==="dump.without-time"');
        await change('structure-segment',0);
        await wait('verified match for a dump without TIME',controlExpr('open-frame')+'?.disabled===false');
        await click(control('open-frame'));
        await wait('linked dump workbench is open','document.querySelector(".swb-frame-label")?.textContent.includes("第 2 / 4 帧 · 原始步号 100")');
        // Observe both real worker transfers. The other log steps belong outside
        // the chosen frames, and only the freshly packed buffer may be detached.
        await cdp.eval(`(() => {
            const post=Worker.prototype.postMessage, transfers=[];
            Worker.prototype.postMessage=function(message,...args) {
                if (!message.lammpsClock) return post.call(this,message,...args);
                const {samples}=message.lammpsClock;
                const entry={action:message.action,type:samples.constructor.name,bytes:samples.byteLength,
                    steps:Array.from(samples).filter((_,i)=>i%3===0)};
                post.call(this,message,...args);
                transfers.push({...entry,after:samples.buffer.byteLength});
            };
            window.finishClockProbe=()=>{Worker.prototype.postMessage=post;delete window.finishClockProbe;return transfers;};
        })()`);
        const clock=await calculateNativeMsd();
        assert.match(clock,/verified LAMMPS thermo Time/);
        assert.ok(Math.abs(Number(clock.trim().split('\n').at(-1).split('\t')[0])-123.45679)<1e-8);
        await click(propertyPanel+' > summary');
        await wait('linked property defaults to the matching segment',`${fieldIn(propertyPanel,'结束帧')}?.value==='2'`);
        await propertyField('分组依据','molecule');
        await propertyField('横轴','log');
        await clickText(propertyPanel+' button','填入当前帧分组');
        await clickText(propertyPanel+' button','计算属性曲线');
        await wait('property chart uses the uniquely matched log clock',`document.querySelector(${q(propertyPanel+' dialog')})?.open`);
        await clickText(propertyPanel+' button','导出属性 DAT');
        assert.match((await saves()).at(-1).text,/x_source=log; x_unit=fs/);
        assert.deepEqual(await cdp.eval('window.finishClockProbe()'),['msd','lammpsProperties'].map(action=>({
            action,type:'Float64Array',bytes:48,steps:[0,100],after:0
        })));
        await clickText(propertyPanel+' button','关闭属性曲线');
        await button('查看此帧 LAMMPS 日志');
        await wait('return preserves the linked run',controlExpr('match-status')+'?.textContent.includes("步号 100")');
        // A single header can contain two restarts hidden by custom column names.
        const customLog=['units metal','run 200','Cycle Clock Temp','WARNING on proc 0: synthetic diagnostic',
            '0 0 298.3','100 .12345679 303.1','0 .35 298.2','100 .45 300',''].join('\n');
        f.files.set(lammpsLog,customLog);
        await click(control('refresh-log'));
        await wait('custom log remains intact before mapping',controlExpr('segment')+'?.options.length===1 && '+controlExpr('record')+'?.max==="4"');
        await change('record',4);
        await click(control('metadata')+' > summary');
        await change('map-step',0);
        await change('map-time',1);
        await click(control('apply-metadata'));
        assert.equal(await cdp.eval(controlExpr('segment')+'.options.length'),2);
        assert.equal(await cdp.eval(controlExpr('segment')+'.value'),'1');
        assert.equal(await cdp.eval(controlExpr('record')+'.value'),'2');
        await change('x-axis','time');
        await click(control('export'));
        const mappedDat=(await saves()).at(-1);
        assert.equal(mappedDat.name,'production.stdout-segment-2.dat');
        assert.match(mappedDat.text,/# User mapping: time = Clock/);
        assert.match(mappedDat.text,/^2\t8\t0\.45\t300$/m);
        assert.doesNotMatch(mappedDat.text,/303\.1/);
        await associate('dump.without-time');
        await wait('mapped runs require an explicit dump segment',controlExpr('structure-segment')+'?.options.length===3');
        assert.equal(await cdp.eval(controlExpr('open-frame')+'.disabled'),true);
        await change('structure-segment',1);
        await wait('second mapped run resolves to frame four',controlExpr('match-status')+'?.textContent.includes("帧 4")');
        await change('segment',0);
        assert.equal(await cdp.eval(controlExpr('structure-segment')+'.value'),'');
        await change('structure-segment',0);
        await change('segment',1);
        assert.equal(await cdp.eval(controlExpr('structure-segment')+'.value'),'1');
        f.files.set(lammpsLog,customLog+'200 .55 301\n');
        await click(control('refresh-log'));
        await wait('append restores mapped segment, record and dump binding',controlExpr('record')+'?.max==="3" && '+controlExpr('match-status')+'?.textContent.includes("帧 4")');
        await click(control('open-frame'));
        await wait('workbench opens the second restart frame','document.querySelector(".swb-frame-label")?.textContent.includes("第 4 / 4 帧 · 原始步号 100")');
        await useField('.swb-msd','结束帧',4);
        await useField('.swb-msd','起始帧',3);
        await button('计算 MSD');
        await wait('MSD uses only the selected restart clock','document.querySelector(".swb-msd-status")?.textContent.includes("1 条曲线")');
        await clickText('.swb-msd button','导出 DAT');
        const mappedClock=(await saves()).at(-1).text;
        assert.match(mappedClock,/verified LAMMPS thermo Time/);
        assert.ok(Math.abs(Number(mappedClock.trim().split('\n').at(-1).split('\t')[0])-100)<1e-8);
        const beforeEdit=f.files.get(lammpsLog);
        f.files.set(lammpsLog,beforeEdit.replace('100 .45 300','100 .65 300'));
        await useField('.swb-msd','时间依据','log');
        await button('计算 MSD');
        await wait('a rewritten thermo table cannot silently change time in an open workbench',
            'document.querySelector(".swb-msd-status")?.textContent.includes("没有已核对的日志时间")');
        f.files.set(lammpsLog,beforeEdit);
        await button('计算 MSD');
        await wait('restoring the verified table makes its clock usable again',
            'document.querySelector(".swb-msd-status")?.textContent.includes("1 条曲线")');
        await button('查看此帧 LAMMPS 日志');
        await wait('reverse link selects the mapped second run',controlExpr('segment')+'?.value==="1" && '+controlExpr('match-status')+'?.textContent.includes("帧 4")');
        await click(control('metadata')+' > summary');
        await change('map-step',-1);
        await change('map-time',-1);
        await click(control('apply-metadata'));
        assert.equal(await cdp.eval(controlExpr('segment')+'.options.length'),1);
        assert.equal(await cdp.eval(controlExpr('record')+'.value'),'4');
        assert.equal(await cdp.eval(controlExpr('structure-segment')+'.value'),'');
        // The same timestamp can appear on distinct steps. Selection and
        // source links must refer to the original samples, even on a thin plot.
        const longLog=['units metal','run 32768','Step Time Temp'];
        for (let i=0;i<=32768;i++) {
            const time=i<8193 ? i : i<=8195 ? 8400 : i+400;
            const temp=i===8193 ? 210 : i===8194 ? 'nan' : i===8195 ? 290 : 230+i%30;
            longLog.push(i+' '+time+' '+temp);
        }
        f.files.set(lammpsLog,longLog.join('\n')+'\n');
        await click(control('refresh-log'));
        await wait('long thermo log loaded',controlExpr('record')+'?.max==="32769"');
        assert.equal(await cdp.eval('document.querySelector(".la-pressure-empty").open'),false);
        assert.equal(await cdp.eval(controlExpr('principal-counts')+'.textContent'),'','defer pressure counts for a log without tensor columns');
        await change('x-axis','time');
        await change('y-axis',2);
        const markers=await cdp.eval(`(() => {
            const canvas=${controlExpr('plot')},ctx=canvas.getContext('2d'),record=${controlExpr('record')};
            const arc=ctx.arc,points=[];
            ctx.arc=function(x,y,r,...args) {
                if (r===3.6) points.push([x,y]);
                return arc.call(this,x,y,r,...args);
            };
            try {
                const pick=value=>{
                    points.length=0;
                    record.value=value;
                    record.dispatchEvent(new Event('change',{bubbles:true}));
                    return points.slice();
                };
                const low=pick(8194),missing=pick(8195),high=pick(8196),inside=pick(16004);
                if (high.length) canvas.dispatchEvent(new MouseEvent('click',{bubbles:true,
                    clientX:canvas.getBoundingClientRect().left+high[0][0]}));
                return {low,missing,high,inside,afterClick:record.value};
            } finally {delete ctx.arc;}
        })()`);
        assert.deepEqual(markers.missing,[]);
        assert.equal(markers.low.length,1);
        assert.equal(markers.high.length,1);
        assert.equal(markers.inside.length,1);
        assert.equal(markers.low[0][0],markers.high[0][0]);
        assert.ok(markers.low[0][1]>markers.high[0][1]);
        assert.equal(markers.afterClick,'8194','a repeated Time value selects the first sample');
        await click('.la-raw-details > summary');
        await wait('source is the original log line after clicking the curve',
            controlExpr('source-lines')+'?.textContent.includes("8197  8193 8400 210")');
        await change('record',16004);
        await wait('source remains selectable outside the overview envelope',
            controlExpr('source-lines')+'?.textContent.includes("16007  16003 16403 243")');
        await click('.la-pressure-empty > summary');
        await wait('empty tensor coverage on request',controlExpr('principal-counts')+'?.textContent.includes("0/32769")');
        f.files.set(lammpsPath,lammpsData.replace('2 atom types','2 atom types\n1 bonds\n1 bond types')+'\nBonds\n\n1 1 1 2\n');
        await associate('sample.data');
        await wait('static structure is shown as a reference',controlExpr('open-reference')+'?.disabled===false');
        await click(control('open-reference'));
        await wait('reference opens in the workbench','document.querySelector(".swb-status")?.textContent.includes("已打开 LAMMPS 参考结构")');
        const bonds='.swb-bond-settings';
        const bondSource=fieldIn(bonds,'键来源');
        const labelCheck=fieldIn(bonds,'显示键长');
        assert.equal(await cdp.eval(bondSource+'?.value'),'auto');
        assert.equal(await cdp.eval(labelCheck+'?.checked'),true);
        await wait('explicit bond drawn', 'document.querySelector(".swb-bond-status")?.textContent.includes("1 个文件键")');
        await useField(bonds,'键来源','distance');
        await wait('distance mode declines to guess missing units', 'document.querySelector(".swb-bond-status")?.textContent.includes("0 个推断键")');
        await useField(bonds,'键来源','auto');
        await wait('explicit bond restored on switching back', 'document.querySelector(".swb-bond-status")?.textContent.includes("1 个文件键")');
        await cdp.eval('leaveStructure()');
        await wait('all structure workers released','window.fixture.activeWorkers===0');
        assert.deepEqual(cdp.errors, []);
        assert.deepEqual(f.unexpected, []);
        console.log('LAMMPS log, DAT, trajectory and bond source workflow passed');
        return;
    }
    await wait('fixture homepage', '!!document.querySelector("#downloadsHome")');
    await screenshot('01-overview');
    await nav('设置');
    const savedServerName = await cdp.eval(`(() => {
        const savedName = db.servers[0].name;
        db.servers[0].name = '文件';
        settings();
        return savedName;
    })()`);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    assert.equal(await cdp.eval('document.querySelector("#settingsServers h3").textContent'), '文件',
        'the user-assigned server name is not translated');
    assert.equal(await cdp.eval('document.querySelector("#rdCfgServer option").textContent'), '文件',
        'server choices preserve the original name');
    await cdp.eval(`db.servers[0].name = ${q(savedServerName)}; window.rdtLocale.setLanguage("zh-CN")`);
    await nav('文件');
    await wait('fixture server choice', '!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');
    await listing();
    await screenshot('02-files');
    const requests=f.calls.length;
    f.deferRpc('list','/');
    try {
        await click('#up');
        await until('the parent directory request is held',()=>f.calls.slice(requests).some(call=>call.action==='list' && call.args.path==='/'));
        await nav('设置');
    } finally {f.releaseRpc();}
    await wait('the pending directory operation settles', 'busyCount===0');
    assert.equal(await cdp.eval('!!document.querySelector("#uiLanguage")'),true,
        'a late directory listing does not replace the Settings page');
    await nav('文件');
    await listing();
    const openAsText=file=>cdp.eval(`void openFile(${q(sid)},${q(file)})`);
    const beforeRead=f.calls.length;
    f.deferRpc('read',previewRace);
    try {
        await openAsText(previewRace);
        await until('the remote preview starts reading',()=>f.calls.slice(beforeRead).some(call=>call.action==='read'));
        await nav('设置');
    } finally {f.releaseRpc();}
    await wait('leaving the reader releases the busy state', 'busyCount===0');
    assert.equal(await cdp.eval('!!document.querySelector("#uiLanguage")'),true,
        'a late preview cannot reopen after navigating away');
    await openAsText(previewRace);
    await wait('the fixture log opens at the tail', `document.querySelector("#content")?.textContent===${q(logTail)} && busyCount===0`);
    await cdp.eval('document.querySelector("#searchText").value="Searchable"');
    await click('#searchNext');
    const beforeFollow=f.calls.length;
    await click('#follow');
    await until('follow polls the file',()=>f.calls.slice(beforeFollow).some(call=>call.action==='read' && call.args.follow));
    await wait('the unchanged poll returns', 'follow && !readerRead');
    assert.equal(await cdp.eval('document.querySelector("#content mark").textContent'),'Searchable');
    assert.equal(await cdp.eval('document.querySelector("#searchText").value'),'Searchable');
    await screenshot('86-follow-search', '#searchText', true);
    const beforeSlowPoll=f.calls.length;
    f.deferRpc('read',previewRace);
    try {
        await cdp.eval('window.fixture.slowFollow=refreshRead("end",0,true); void 0');
        await until('a second follow read is held',()=>f.calls.slice(beforeSlowPoll).some(call=>call.action==='read' && call.args.follow));
        await click('#start');
        await wait('manual navigation shows the start while follow is pending',`document.querySelector("#content")?.textContent===${q(logHead)}`);
    } finally {f.releaseRpc();}
    await cdp.eval('window.fixture.slowFollow');
    assert.equal(await cdp.eval('document.querySelector("#content").textContent'),logHead,'the old tail cannot overwrite the beginning');
    assert.equal(await cdp.eval('document.querySelector("#searchText").value'),'Searchable','paging retains the search term');
    const beforeNext=f.calls.length;
    await click('#later');
    await wait('next displays the complete UTF-8 tail',`document.querySelector("#content")?.textContent===${q(logTail)}`);
    assert.equal(f.calls.slice(beforeNext).find(call=>call.action==='read')?.args.offset,logPageCut,
        'next uses the logical page boundary, including when the prior page completed a split character');
    assert.equal(await cdp.eval('document.querySelector("#later").disabled'),true);
    await click('#earlier');
    await wait('previous returns to the beginning',`document.querySelector("#content")?.textContent===${q(logHead)}`);
    await nav('文件');
    await listing();
    const beforePassword=f.calls.length;
    await openAsText(lockedPreview);
    await wait('the test login password dialog appears','!!document.querySelector("#pwInput")');
    await click('#closeSheet');
    await wait('closing the password dialog releases the UI','busyCount===0');
    assert.equal(f.calls.slice(beforePassword).some(call=>call.action==='setPassword'),false);
    const beforeEditor=f.calls.length;
    f.deferRpc('editorRead',previewRace);
    try {
        await cdp.eval(`void openEditor(${q(sid)},${q(previewRace)})`);
        await until('the editor is reading',()=>f.calls.slice(beforeEditor).some(call=>call.action==='editorRead'));
        await nav('设置');
    } finally {f.releaseRpc();}
    await wait('cancelled editor load settles','busyCount===0');
    assert.equal(await cdp.eval('document.querySelector("#modal").children.length'),0,
        'a late editor load does not put a dialog on another page');
    await nav('文件');
    await listing();
    const previousLog=root+'/before-diff.txt', updatedLog=root+'/after-diff.txt';
    f.files.set(previousLog,logHead);
    f.files.set(updatedLog,logTail);
    try {
        await cdp.eval(`compareFiles({server:${q(sid)},path:${q(previousLog)}},{server:${q(sid)},path:${q(updatedLog)}})`);
        assert.match(await cdp.eval('document.querySelector("#diffResult").textContent'),/^\+ Tail/m);
        await click('#closeSheet');
    } finally {
        f.files.delete(previousLog); f.files.delete(updatedLog);
    }
    // Use only in-memory files. Closing a conflict dialog must end the upload without a write.
    const existingUpload=root+'/upload-existing.txt';
    f.files.set(existingUpload,'existing fixture contents');
    try {
        const beforeConflict=f.calls.length;
        await cdp.eval('void task(()=>uploadFiles([new File(["fixture replacement"],"upload-existing.txt")]))');
        await wait('the test upload conflict dialog appears','!!document.querySelector("#upOverwrite")');
        await screenshot('87-upload-conflict');
        await click('#closeSheet');
        await wait('closing the conflict dialog releases the UI','busyCount===0');
        assert.equal(f.calls.slice(beforeConflict).some(call=>call.action==='uploadData'),false);
    } finally {f.files.delete(existingUpload);}
    await cdp.eval(`(() => {
        const click=HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click=function(){window.fixture.pendingFilePicker=this;};
        try {document.querySelector("#upload").click();}
        finally {HTMLInputElement.prototype.click=click;}
    })()`);
    await cdp.eval(`void openDir(${q(sid)},${q(refFolder)})`);
    await wait('the user browses another folder before a picker returns',`path===${q(refFolder)} && busyCount===0`);
    const beforePicker=f.calls.length;
    await cdp.eval(`(() => {
        const input=window.fixture.pendingFilePicker;
        const files=new DataTransfer();files.items.add(new File(["fixture data"],"upload-later.txt"));
        input.files=files.files;input.dispatchEvent(new Event("change"));
    })()`);
    await wait('the upload finishes in its original folder','busyCount===0 && document.querySelector("#messages").textContent.includes("已上传")');
    const upload=f.calls.slice(beforePicker).find(call=>call.action==='uploadData');
    assert.equal(upload.args.path,root);
    assert.equal(upload.args.policy,'rename','only confirmed duplicates may be overwritten');
    assert.equal(await cdp.eval('path'),refFolder,'finishing an upload does not redirect the file browser');
    const beforeCancel=f.calls.length;
    f.deferRpc('uploadData',refFolder);
    try {
        await cdp.eval('void task(()=>uploadFiles([new File(["in flight"],"upload-cancel.txt")]))');
        await until('the upload RPC is held while the app is busy',
            ()=>f.calls.slice(beforeCancel).some(call=>call.action==='uploadData'));
        await nav('传输'); await click('[data-ttab="active"]');
        await cdp.eval(`window.onNative('transferProgress',{id:'upload-cancel-fixture',method:'regular',
            direction:'upload',status:'running',name:'upload-cancel.txt',server:${q(sid)},
            remote:${q(refFolder+'/upload-cancel.txt')},done:3,total:9})`);
        assert.equal(await cdp.eval('busyCount'),1);
        await screenshot('65-transfers',null,true);
        await click('[data-tid="upload-cancel-fixture"] button');
        await until('cancellation reaches the backend while upload is still active',()=>f.calls.slice(beforeCancel)
            .some(call=>call.action==='cancelUpload' && call.args.id==='upload-cancel-fixture'));
        await cdp.eval(`window.onNative('transferProgress',{id:'upload-cancel-fixture',method:'regular',
            direction:'upload',status:'cancelled',name:'upload-cancel.txt'})`);
    } finally {f.releaseRpc();}
    await wait('cancelled upload fixture releases the busy state','busyCount===0');
    await cdp.eval(`void openDir(${q(sid)},${q(root)})`);
    await listing();
    console.log('PASS: cancelled navigation and log polling cannot repaint stale content; modal close and upload destinations are safe');
    assert.deepEqual(await cdp.eval(`(() => {
        const row=[...document.querySelectorAll("#fileList .file")].find(node=>node.querySelector(".fileName").textContent==="XDATCAR");
        const actualOpen=openFile, opened=[];
        const pointer=(node, type, detail)=>node.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,detail}));
        try {
            openFile=(server,path)=>opened.push(path);
            const name=row.querySelector(".fileName");
            pointer(name,"click",1);pointer(name,"click",2);pointer(name,"dblclick",2);
            pointer(row.querySelector(".symbol"),"dblclick",2);
            return opened;
        } finally {openFile=actualOpen;}
    })()`), [source,source], 'double-clicking a name or the row background opens the file once');
    await click('#multi');
    assert.deepEqual(await cdp.eval(`(() => {
        const row=[...document.querySelectorAll("#fileList .file")].find(node=>node.querySelector(".fileName").textContent==="XDATCAR");
        const open=row.querySelector(".open");
        open.click();
        return [row.isConnected,row.querySelector("input").checked,selectedPaths.size];
    })()`), [true,true,1], 'file multi-select updates the checkbox without replacing the focused row');
    const beforeDownload=f.calls.length;
    await click('#batchDl');
    await wait('batch download destination sheet opens','!!document.querySelector("#bdPick")');
    await screenshot('88-batch-download');
    await click('#closeSheet');
    await wait('closing the batch download sheet releases the UI','busyCount===0');
    assert.equal(f.calls.slice(beforeDownload).some(call=>call.action==='batchDownload'),false);
    await click('#multi');
    if (process.env.RDT_CP2K_ONLY !== '1') {
    await openSource();
    await frame(1, 4);
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:960,height:700,deviceScaleFactor:1,mobile:false});
    await wait('narrow workbench shows the canvas and tool tabs side by side',visibleWorkbenchTools)
        .catch(async error=>{
            error.message+=' '+JSON.stringify(await cdp.eval(`Object.fromEntries(['.swb','.swb-view-controls','.swb-camera-controls','.swb-display-controls','.swb-canvas'].map(selector=>[selector,document.querySelector(selector).getBoundingClientRect().toJSON()]))`));
            throw error;
        });
    await button('收起工具');
    assert.equal(await cdp.eval('document.querySelector(".swb-inspector-shell").hidden'),true);
    await button('展开工具');
    const tab=(name)=>clickText('.swb [role=tab]',name);
    await tab('编辑');
    assert.equal(await cdp.eval('document.querySelector(".swb .rdt-pane.is-active summary").textContent'),'编辑');
    await cdp.eval('document.querySelector(".swb [role=tab][aria-selected=true]").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true,cancelable:true}))');
    assert.equal(await cdp.eval('document.querySelector(".swb [role=tab][aria-selected=true]").textContent'),'分析');
    await tab('显示');
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    assert.equal(await cdp.eval('page'), 'structure');
    assert.equal(await cdp.eval('document.querySelector(".swb-path").textContent'), source);
    assert.equal(reads().length, 1);
    await wait('structure canvas contains drawn pixels', `(() => {
        const c = document.querySelector('.swb canvas');
        return c?.width > 0 && c?.height > 0 && c.getContext('2d').getImageData(0, 0, c.width, c.height).data
            .some((n, i) => i % 4 === 3 && n > 0);
    })()`);
    const legend = await cdp.eval(`(async () => {
        const {elementStyle} = await import('/structure/visual/elements.mjs');
        return [...document.querySelectorAll('.swb-legend-list li')].map(li => {
            const dot = li.querySelector('.swb-legend-dot'), actual = getComputedStyle(dot).backgroundColor;
            const expected = document.createElement('span');
            expected.style.backgroundColor = elementStyle(li.textContent.trim().split(' ')[0]).color;
            return [dot.getBoundingClientRect().width, actual, expected.style.backgroundColor];
        });
    })()`);
    assert.equal(legend.length, 2);
    assert.ok(legend.every(([width, actual, expected]) => width >= 10 && actual === expected));
    assert.notEqual(legend[0][1], legend[1][1]);
    await screenshot('03-workbench');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('workbench offers the English atom table tab beside Display',
        '[...document.querySelectorAll(".swb [role=tab]")].map(b=>b.textContent.trim()).join(",")==="Display,Atom table,Edit,Analysis,Export"');
    await screenshot('82-workbench-english', null, true);
    await clickText('.swb summary','Atom appearance');
    await set('Global atom size (%)',0);
    await wait('the numeric field shows a translated validation error',
        `document.querySelector(".swb-status").textContent.includes("Please enter a value between") &&
        !document.querySelector(".swb-status").hidden && ${field('Global atom size (%)')}.getAttribute("aria-invalid")==="true"`);
    await cdp.eval(`(() => {
        const control = ${field('Global atom size (%)')};
        control.value = '100';
        control.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    assert.equal(await cdp.eval('document.querySelector(".swb-status").hidden'),true,
        'correcting a numeric field clears its localized validation error');
    await set('Global atom size (%)',100);
    await clickText('.swb summary','Atom appearance');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('restored Chinese workspace without remounting the frame',
        'document.documentElement.lang==="zh-CN" && document.querySelector(".swb-frame-label")?.textContent.includes("第")');
    assert.equal(await cdp.eval('getComputedStyle(document.querySelector(".swb-fixed-key")).display'), 'none');
    await chooseAtom();
    assert.deepEqual(await xyz(), [1, 2, 3]);
    await set('帧序号（从 1 开始）', 3);
    await button('跳转');
    await frame(3, 29);
    await chooseAtom();
    await screenshot("11-trajectory", null, true);
    assert.deepEqual(await xyz(), [6, 3, 1]);
    await set('原始步号', 17);
    await button('查找');
    await frame(2, 17);
    await chooseAtom();
    assert.deepEqual(await xyz(), [3, 4, 2]);
    assert.equal(await readOnly(), true, 'trajectory atom inputs are disabled');
    assert.equal(reads().length, 1, 'frame navigation did not reread the remote file');
    console.log('PASS: XDATCAR file row opens a painted workbench; ordinals 1–3 resolve IDs 4, 17, and 29');

    await button('复制此帧以编辑');
    assert.match(await cdp.eval('document.querySelector(".swb-frame-label").textContent'), /^编辑副本/);
    assert.equal(await readOnly(), false);
    const abc = () => cdp.eval(`[${['a', 'b', 'c'].map(label => `${field(label)}.valueAsNumber`).join(',')}]`);
    await set('坐标表示', 'fractional');
    assert.deepEqual(await abc(), [.375, .5, .25]);
    await set('a', .59375);
    const beforeCoordinatePreview=await canvasImage();
    const canvasTop = () => cdp.eval('document.querySelector(".swb-view > canvas").getBoundingClientRect().top');
    await cdp.eval(`${field('a')}.focus({preventScroll:true})`);
    assert.ok(await cdp.eval(`${field('a')}===document.activeElement && ${field('a')}.form.checkValidity()`), 'fractional position is focused and valid');
    const beforeCoordinateTop=await canvasTop();
    await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await wait('Enter opens the inline coordinate preview','!document.querySelector(".swb-edit-review").hidden');
    assert.equal(await canvasTop(),beforeCoordinateTop);
    assert.match(await cdp.eval('document.querySelector(".swb-edit-review").textContent'), /\(3, 4, 2\) → \(4\.75, 4, 2\)/);
    assert.ok(await cdp.eval('document.querySelector(".swb-inline-edit-review").previousElementSibling.matches("form")'));
    assert.notEqual(await canvasImage(),beforeCoordinatePreview);
    assert.equal(await cdp.eval('document.querySelector(".swb-export .swb-primary").disabled'), true);
    await screenshot("12-coordinate-edit", ".swb-edit-review", true);
    await button('取消预览');
    assert.deepEqual(await abc(), [.375, .5, .25]);
    await set('a', .59375);
    await button('预览原子修改');
    await button('应用修改');
    assert.deepEqual(await abc(), [.59375, .5, .25]);
    await set('坐标表示', 'cartesian');
    assert.deepEqual(await xyz(), [4.75, 4, 2]);
    await button('撤销');
    assert.deepEqual(await xyz(), [3, 4, 2]);
    await button('重做');
    assert.deepEqual(await xyz(), [4.75, 4, 2]);
    await set('a X', 4);
    await button('预览晶胞修改');
    assert.match(await cdp.eval('document.querySelector(".swb-cell-feedback").textContent'), /保留哪种坐标/);
    await set('晶胞变化时', 'cartesian');
    await button('预览晶胞修改');
    await screenshot("13-cell-edit", ".swb-edit-review", true);
    assert.match(await cdp.eval('document.querySelector(".swb-edit-review").textContent'), /0 \/ 2/);
    await button('应用修改');
    assert.deepEqual(await xyz(), [4.75, 4, 2]);
    await button('预览周期回卷');
    assert.match(await cdp.eval('document.querySelector(".swb-edit-review").textContent'), /回卷 2 \/ 2/);
    await button('应用修改');
    assert.deepEqual(await xyz(), [.75, 4, 2]);
    await button('撤销');
    assert.deepEqual(await xyz(), [4.75, 4, 2]);
    await button('撤销');
    await set('a X', 4);
    await set('晶胞变化时', 'fractional');
    await button('预览晶胞修改');
    assert.match(await cdp.eval('document.querySelector(".swb-edit-review").textContent'), /2 \/ 2/);
    await button('应用修改');
    assert.deepEqual(await xyz(), [2.375, 4, 2]);
    await button('撤销');
    assert.deepEqual(await xyz(), [4.75, 4, 2]);
    console.log('PASS: fraction switching, preview/cancel, undo/redo, explicit cell modes, and wrapping');
    await set('c 边界', 'unknown');
    await set('晶胞变化时', 'cartesian');
    await button('预览晶胞修改');
    await button('应用修改');
    await set('格式', 'extxyz');
    await set('保存位置', 'local');
    await button('导出');
    assert.match(await cdp.eval('document.querySelector(".swb-status").textContent'), /不能保留未知周期边界/);
    assert.deepEqual(await saves(), []);
    await button('撤销');
    await set('格式', 'poscar');
    await button('导出');
    await wait('POSCAR single-frame conversion warning', '!document.querySelector(".swb-review").hidden');
    assert.deepEqual(await saves(), [], 'nothing is saved before conversion warning is accepted');
    await button('接受警告并导出');
    await wait('local export completed', 'document.querySelector(".swb-status").textContent.includes("已导出")');
    const local = await saves();
    assert.equal(local.length, 1);
    checkExport(local[0], localName);
    assert.match(local[0].text,/0\.0000000000/);
    assert.deepEqual(exports(), [], 'local native save did not send remote export RPC');

    await button('返回轨迹');
    await frame(2, 17);
    await chooseAtom();
    assert.equal(await readOnly(), true);
    assert.deepEqual(await xyz(), [3, 4, 2], 'original middle-frame coordinates are unchanged in the same session');
    await button('查看编辑副本');
    await chooseAtom();
    assert.deepEqual(await xyz(), [4.75, 4, 2], 'the separately edited copy is intact');
    await set('保存位置', 'remote');
    await button('导出');
    await button('接受警告并导出');
    await wait('remote export filename dialog', '!!document.querySelector(".swb-export-dialog[open]")');
    assert.equal(await cdp.eval('document.querySelector("#structureExportName").value'), localName);
    await clickText('.swb-export-dialog button', '取消');
    await wait('remote export cancelled', 'document.querySelector(".swb-status").textContent.includes("已取消")');
    assert.deepEqual(exports(), []);
    await button('导出');
    await button('接受警告并导出');
    await wait('remote export filename dialog reopened', '!!document.querySelector(".swb-export-dialog[open]")');
    await cdp.eval(`document.querySelector('#structureExportName').value = ${q(remoteName)}`);
    await clickText('.swb-export-dialog button', '继续');
    await wait('remote export completed', 'document.querySelector(".swb-status").textContent.includes("已导出")');
    assert.deepEqual(exports(), [{ server: sid, source, name: remoteName, format: 'poscar', text: local[0].text }]);
    assert.deepEqual([...f.files], [[source, xdatcar], [lammpsPath, lammpsData], [slabPath, slab], [cifPath, symmetryCif],
        [perovskitePath, perovskite], [largePath, largeTrajectory], [crowdedPath, crowded], [outsidePath,outside],
        [`${root}/${remoteName}`, local[0].text]]);
    console.log('PASS: edits affect only the copy; local native and remote RPC exports carry the same two-atom POSCAR');

    await nav('概览');
    await wait('mounted workbench disposed on sidebar navigation', `!!document.querySelector('#downloadsHome') && !document.querySelector('.swb') && window.fixture.activeWorkers === 0`);
    await nav('文件');
    await listing();
    await openSource();
    await frame(1, 4);
    assert.equal(await cdp.eval('window.fixture.activeWorkers'), 1, 'reopening starts just one fresh parser');
    await set('原始步号', 17);
    await button('查找');
    await frame(2, 17);
    await chooseAtom();
    assert.deepEqual(await xyz(), [3, 4, 2], 'fresh read of the original still returns its unedited middle frame');
    await button('关闭工作台');
    await listing();
    assert.equal(await cdp.eval('window.fixture.activeWorkers'), 0);

    f.deferRead();
    await openSource();
    await until('third structure read is in flight', () => reads().length === 3);
    await nav('文件');
    await listing();
    await wait('loading workbench read aborts on navigation', 'window.fixture.abortedReads === 1 && window.fixture.activeWorkers === 0');
    f.releaseRead();
    assert.equal(await cdp.eval('page'), 'files');
    assert.equal(await cdp.eval('!!document.querySelector(".swb")'), false, 'late reply cannot mount a stale workbench');
    assert.equal(await cdp.eval('window.fixture.activeWorkers'), 0);
    console.log('PASS: sidebar and Close terminate the parser; stale in-flight reads never remount the workbench');

    await clickText('#fileList .open .fileName', 'sample.data');
    await wait('LAMMPS settings mount with raw frame', '!!document.querySelector(".swb-lammps-settings fieldset:enabled")');
    await chooseAtom();
    assert.deepEqual(await xyz(), [.1, .2, .3]);
    await set('格式', 'cif');
    await set('保存位置', 'local');
    await button('导出');
    await wait('unknown units block export', 'document.querySelector(".swb-status").textContent.includes("长度单位")');
    await set('原始坐标的长度单位', 'nm');
    await button('应用补充信息');
    await chooseAtom();
    assert.deepEqual(await xyz(), [1, 2, 3]);
    await button('导出');
    await wait('unknown element blocks export', 'document.querySelector(".swb-status").textContent.includes("有效元素")');
    await set('类型 → 元素（每行一条；覆盖同类型的文件元素）', '1=Si\n2=O');
    await button('应用补充信息');
    await button('导出');
    await wait('unknown PBC blocks CIF export', 'document.querySelector(".swb-status").textContent.includes("周期边界条件")');
    for (const axis of ['X', 'Y', 'Z']) await set(`${axis} 方向 PBC`, 'yes');
    await button('应用补充信息');
    await chooseAtom();
    assert.deepEqual(await xyz(), [1, 2, 3], 'repeated settings do not rescale an already converted frame');
    await button('会话管理'); await set('会话名称','纳米原始坐标'); await button('保存命名会话');
    await button('关闭会话管理');
    await set('原始坐标的长度单位','angstrom'); await button('应用补充信息');
    await chooseAtom(); assert.deepEqual(await xyz(),[.1,.2,.3]);
    await button('会话管理'); await button('恢复所选会话');
    await wait('named LAMMPS session is restored','document.querySelector(".swb-status").textContent.includes("已恢复")');
    assert.equal(await cdp.eval(field('原始坐标的长度单位')+'.value'),'nm');
    await chooseAtom();
    assert.deepEqual(await xyz(),[1,2,3],'same-frame named restoration reinterprets raw LAMMPS coordinates');
    assert.equal((await saves()).length, 1, 'blocked exports never reached native save');
    await button('导出');
    if (await cdp.eval('!document.querySelector(".swb-review").hidden')) await button('接受警告并导出');
    await wait('CIF export allowed after explicit metadata', 'window.fixture.saves.length === 2');
    const cif = (await saves())[1].text;
    assert.match(cif, /_cell_length_a\s+20(?:\.0+)?\b/);
    assert.match(cif, /\bSi\b/);
    await button('恢复文件设置');
    await chooseAtom();
    assert.deepEqual(await xyz(), [.1, .2, .3]);
    assert.match(await cdp.eval('document.querySelector(".swb-view").textContent'), /0 个推断键.*未确认 Å/);
    await clickText('.swb summary', '成键与键长');
    await set('统一成键截断', 1);
    await button('应用统一截断');
    assert.match(await cdp.eval('document.querySelector(".swb-view").textContent'), /1 个推断键/);
    await chooseAtom();
    assert.equal(await cdp.eval(field('元素')+'.value'),'X');
    await set('元素','');
    await set('坐标表示','fractional');
    for (const [axis,value] of [['a',.2],['b',.3],['c',.4]]) await set(axis,value);
    await button('预览原子修改'); await button('应用修改');
    await set('坐标表示','cartesian');
    assert.deepEqual(await xyz(),[.4,.6,.8],'fractional position applies when the source only has atom types');
    assert.equal(f.files.get(lammpsPath), lammpsData);
    await button('关闭工作台'); await listing(); await clickText('#fileList .open .fileName','sample.data');
    await wait('LAMMPS source reopened','!!document.querySelector(".swb-lammps-settings fieldset:enabled")');
    await set('原始坐标的长度单位','nm'); await button('应用补充信息');
    await button('会话管理');
    await wait('LAMMPS edit recovery is available','[...document.querySelectorAll(".swb-session-dialog button")].some(b=>b.textContent==="恢复编辑副本" && !b.disabled)');
    await button('恢复编辑副本');
    await wait('LAMMPS recovery is applied','document.querySelector(".swb-status").textContent.includes("已恢复自动保存")');
    assert.equal(await cdp.eval(field('原始坐标的长度单位')+'.value'),'file');
    await chooseAtom();
    assert.deepEqual(await xyz(),[.4,.6,.8]);
    await screenshot('76-lammps-metadata', null, true);
    assert.match(await cdp.eval('document.querySelector(".swb-frame-label").textContent'),/原始长度单位/);
    await button('关闭工作台');
    console.log('PASS: LAMMPS named view and edit recovery synchronize raw coordinates, units, and structure export');

    await listing();
    await clickText('#fileList .open .fileName', 'tilted.extxyz');
    await wait('tilted slab loaded', 'document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
    assert.equal(await cdp.eval(`${field('c 轴终点')}.matches(':disabled')`), true);
    assert.equal(await cdp.eval(`${field('c 轴终点')}.matches(':disabled')`), true);
    await set('投影', 'orthographic');
    await set('从哪边看',1);await cdp.eval('document.querySelector("[data-apply-view]").click()');
    await cdp.eval('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => { window.fixture.axisView = document.querySelector(".swb-canvas").toDataURL(); resolve(true); })))');
    await set('从哪边看',4);await cdp.eval('document.querySelector("[data-apply-view]").click()');
    await wait('skew b axis and (010) normal produce different views', 'document.querySelector(".swb-canvas").toDataURL() !== window.fixture.axisView');
    await button('适应窗口');
    await atomTableTab();
    await wait('atom table has both rows', 'document.querySelectorAll(".swb-atom-table tbody tr").length === 2');
    await set('按约束筛选', 'fixed');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tbody tr").length'), 1);
    await set('按约束筛选', '');
    await set('按元素筛选', 'O');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tbody tr").length'), 1);
    await set('按元素筛选', '');
    await set('按原子 ID 筛选', '5');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tbody tr").length'), 1);
    await click('.swb-atom-table button[aria-label="定位原子 1 · ID 5"]');
    assert.match(await cdp.eval('document.querySelector(".swb-atom-table button[aria-current=true]").textContent'), /#1/);
    await click('.swb-atom-table button[aria-label="删除原子 ID 5"]');
    assert.ok(await cdp.eval('document.querySelector(\'.swb-atom-table tr[data-deleted="true"] button[aria-label="还原原子 ID 5"]\')?.textContent==="还原"'));
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tbody td").length'),5);
    await click('.swb-atom-table button[aria-label="还原原子 ID 5"]');
    assert.equal(await cdp.eval('document.querySelector(".swb-atom-table tbody tr").dataset.deleted'),'false');
    await set('按原子 ID 筛选', '');
    await clickText('.swb summary', '周期镜像与超胞');
    await setImageRadius('a',1);
    assert.ok(await cdp.eval('document.querySelector(".swb-tool-group").textContent.includes("额外显示 2 个晶胞")'));
    await clickText('.swb summary', '晶面与晶层');
    await set('晶面位置 t', 0.2);
    await set('法向距离下限', 0);
    await set('法向距离上限', 0);
    const beforePlane = await canvasImage();
    await button('计算晶面与晶层');
    assert.match(await cdp.eval('document.querySelector(".swb-plane-status").textContent'), /\(1 1 0\).*3\.42997 Å.*4 边截面.*当前帧 1 个晶层原子/);
    const paintedPlane = await canvasImage();
    assert.notEqual(paintedPlane, beforePlane);
    await click('.swb-plane input[type=checkbox]');
    const withoutPlane = await canvasImage();
    assert.notEqual(withoutPlane, paintedPlane, 'plane visibility changes the canvas');
    await set('投影', 'perspective');
    const beforeAlign = await canvasImage();
    await button('沿法向观察');
    assert.equal(await cdp.eval(`${field('投影')}.value`), 'orthographic');
    assert.notEqual(await canvasImage(), beforeAlign);
    await set('晶层显示', 'only');
    await screenshot("14-planes", ".swb-plane-status", true);
    await atomTableTab();
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll(".swb-atom-table tbody [aria-current]")].map(button => button.textContent)'), ['#1']);
    await set('按元素筛选', 'O');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tbody tr").length'), 0);
    await set('按元素筛选', '');
    await set('格式', 'extxyz');
    await set('保存位置', 'local');
    await button('导出');
    await wait('mirror display still exports the base slab', 'window.fixture.saves.length === 3');
    assert.match((await saves())[2].text, /^2\n/);
    await button('清除晶面与晶层');
    await atomTableTab();
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tbody tr").length'), 2);
    console.log('PASS: skew (1 1 0) clipping, signed layer selection, normal view, filtered table and full-frame export');
    await setRanges([[0,2],[0,2],[0,1]]);
    assert.ok(await cdp.eval('document.querySelector(".swb-frame-label").textContent.includes("8 个原子")'));
    await set('小数位数',4);
    await button('导出');
    await wait('expanded slab exported', 'window.fixture.saves.length === 4');
    const supercell = (await saves())[3].text.trim().split('\n');
    assert.equal(supercell[0], '8');
    assert.match(supercell[1], /pbc="T T F"/);
    assert.deepEqual(supercell[1].match(/Lattice="([^"]+)"/)[1].trim().split(/\s+/).map(Number), [8,0,0,2,10,0,0,0,20]);
    assert.match(supercell[1], /Origin="1\.0000 2\.0000 3\.0000"/);
    assert.equal(supercell.filter(row => /^Si.* F F F$/.test(row)).length, 4);
    const rows = supercell.slice(2).map(row => row.split(/\s+/));
    assert.equal(new Set(rows.map(row => row[4])).size, 8);
    assert.ok(rows.some(row => row.slice(0,4).join(' ') === 'Si 6.5000 7.5000 4.0000'));
    await button('撤销');
    assert.ok(await cdp.eval('document.querySelector(".swb-frame-label").textContent.includes("2 个原子")'));
    assert.equal(await cdp.eval(`${field('a X')}.valueAsNumber`), 4);
    await button('重做');
    assert.equal(await cdp.eval(`${field('a X')}.valueAsNumber`), 8);
    assert.equal(f.files.get(slabPath), slab);
    await button('关闭工作台');
    console.log('PASS: crystallographic views, atom table, display-only mirrors and 2×2×1 skew slab preview/export/undo/redo');

    await listing();
    await clickText('#fileList .open .fileName', 'inversion.cif');
    await wait('CIF inversion expanded in the workbench', 'document.querySelector(".swb-frame-label")?.textContent.includes("3 个原子")');
    assert.match(await cdp.eval('document.querySelector(".swb-warnings").textContent'), /P -1 对称展开.*2 个位点 → 3 个晶胞原子/);
    await set('原子序号（从 1 开始）', 3);
    await button('选择');
    assert.deepEqual(await xyz(), [4.375, 3.75, 3.125]);
    assert.ok(await cdp.eval('document.querySelector(".swb").textContent.includes("CIF 导入位点 O1 · 操作 invert")'));
    await set('格式', 'cif');
    await set('保存位置', 'local');
    await button('导出');
    await wait('CIF export warns the expanded structure is P1', '!document.querySelector(".swb-review").hidden');
    await button('接受警告并导出');
    await wait('expanded CIF saved', 'window.fixture.saves.length === 5');
    const {parseCif} = await import('../web/structure/vasp.mjs');
    const exportedCif = (await saves())[4].text;
    assert.match(exportedCif, /_space_group_name_H-M_alt 'P 1'/);
    assert.deepEqual(parseCif(exportedCif).getFrame(0).atoms.map(atom => atom.position),
        [[0,0,0], [.625,1.25,1.875], [4.375,3.75,3.125]]);
    assert.equal(f.files.get(cifPath), symmetryCif);
    await button('关闭工作台');
    console.log('PASS: non-P1 CIF imports through the worker, shows atom provenance and exports all positions as P1');

    await listing();
    await clickText('#fileList .open .fileName', 'SrTiO3.vasp');
    await wait('SrTiO3 imports into the workbench', 'document.querySelector(".swb-frame-label")?.textContent.includes("5 个原子")');
    await clickText('.swb summary', '配位分析');
    await atomTableTab();
    await clickText('.swb-atom-table button', '#2');
    await set('邻居元素', 'O');
    await set('距离上限', 2.1, '.swb-coordination');
    await button('计算邻居');
    const coordinationStatus = () => cdp.eval('document.querySelector(".swb-coordination-status").textContent');
    const neighborRows = () => cdp.eval('[...document.querySelectorAll(".swb-neighbor-table tbody tr")].map(row => [...row.cells].map(cell => cell.textContent))');
    assert.match(await coordinationStatus(), /#2 Ti · 配位数 6/);
    assert.equal(await cdp.eval('document.querySelector(".swb-polyhedron-status").textContent'), '8 面 · 12 边');
    await screenshot("15-coordination", ".swb-neighbor-table", true);
    const expectedOxygen = [
        ['#3 O', '2', '[0, 0, 0]'], ['#3 O', '2', '[0, 0, 1]'],
        ['#4 O', '2', '[0, 0, 0]'], ['#4 O', '2', '[0, 1, 0]'],
        ['#5 O', '2', '[0, 0, 0]'], ['#5 O', '2', '[1, 0, 0]']
    ];
    assert.deepEqual(await neighborRows(), expectedOxygen);
    const completeImage = await canvasImage();
    await set('配位多面体', 'edges');
    const wireImage = await canvasImage();
    assert.notEqual(wireImage, completeImage, 'turning fill off changes the painted viewport');
    await set('配位多面体', 'off');
    const basicImage = await canvasImage();
    assert.notEqual(basicImage, wireImage, 'turning edges off changes the painted viewport');
    await click('.swb-neighbor-table tbody tr:nth-child(6) button');
    assert.notEqual(await canvasImage(), basicImage, 'a periodic neighbor is highlighted even with mirrors and hull off');
    assert.equal(await cdp.eval('document.querySelector(".swb-neighbor-table [aria-pressed=true]")?.textContent'), '#5 O');
    await clickText('.swb summary', '周期镜像与超胞');
    await setImageRadius('a',1);
    await button('计算邻居');
    assert.match(await coordinationStatus(), /配位数 6/);
    assert.deepEqual(await neighborRows(), expectedOxygen);
    await set('距离下限', 2.01, '.swb-coordination');
    await button('计算邻居');
    assert.match(await coordinationStatus(), /配位数 0/);
    await atomTableTab();await clickText('.swb-atom-table button', '#1');
    assert.match(await coordinationStatus(), /#1 Sr · 设定范围后计算邻居/);
    await tab('编辑');
    await clickText('.swb summary','原子约束');
    await clickText('.swb summary','单原子约束');
    assert.ok(await cdp.eval('document.querySelector(".swb-constraints fieldset.swb-atom-constraints").closest("details").open && document.querySelector(".swb-constraints .swb-constraint-settings")'));
    await set('X',.125);
    await button('固定原子');
    const atomConstraintState=()=>cdp.eval('document.querySelector(".swb-constraint-target").textContent');
    assert.match(await atomConstraintState(), /Sr.*固定/);
    assert.equal((await xyz())[0],.125,'editing constraints keeps unsubmitted position fields');
    await cdp.eval(`${field('b 可移动')}.click()`);
    assert.match(await atomConstraintState(), /Sr.*部分固定/);
    await button('撤销'); assert.match(await atomConstraintState(),/Sr.*固定/);
    await button('重做'); assert.match(await atomConstraintState(),/Sr.*部分固定/);
    await set('格式','poscar');
    await set('保存位置','local');
    await button('导出');
    await wait('mixed constraint export asks for confirmation', '!document.querySelector(".swb-review").hidden');
    await button('接受警告并导出');
    await wait('single atom constraints are exported', 'window.fixture.saves.length === 6');
    assert.match((await saves())[5].text,/Selective dynamics/i);
    assert.match((await saves())[5].text,/0\.0+\s+0\.0+\s+0\.0+\s+F\s+T\s+F/i);
    await button('清除约束'); assert.match(await atomConstraintState(), /Sr.*未记录/);
    console.log('PASS: VASP single-atom constraints update directly, round-trip flags, undo and preserve pending coordinates');
    await button('关闭工作台');
    console.log('PASS: SrTiO3 coordination table, 6 periodic images, octahedron display, neighbor highlight and cutoff invalidation');
    await listing();
    f.deferTail();
    try {
        await cdp.eval(`openStructure(${q(sid)},${q(largePath)},'xdatcar',undefined,
            {kind:'frame',path:${q(outcarPath)},ordinal:2,step:29,ionic:3})`);
        await wait('two frames are available while the trailing chunk is blocked',
            'document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 2 帧 · 原始步号 4") && document.querySelector(".swb-index-status")?.textContent.includes("后台索引中")');
        assert.match(await cdp.eval('document.querySelector(".swb-index-status").textContent'),/可查看第 1–2 帧/);
        await cdp.eval(`(() => {
            const original = Worker.prototype.postMessage;
            window.scrubReads = [];
            Worker.prototype.postMessage = function(data,...args) {
                if (data.action === 'frame') window.scrubReads.push(data.index);
                return original.call(this,data,...args);
            };
            window.restoreScrubWorker = () => { Worker.prototype.postMessage = original; };
            const slider = document.querySelector('.swb-timeline input[type=range]');
            for (const value of ['2','1','2']) {
                slider.value = value; slider.dispatchEvent(new Event('input'));
            }
            window.guardWhileScrubbing=[...document.querySelectorAll('.swb button')].find(button=>button.textContent==='保存图片').disabled;
            slider.dispatchEvent(new Event('change'));
        })()`);
        assert.equal(await cdp.eval('window.guardWhileScrubbing'),true,'image export is disabled while the requested frame is pending');
        await wait('indexed frame 2 can render with the rest of the remote file blocked',
            'document.querySelector(".swb-frame-label")?.textContent.includes("第 2 / 2 帧 · 原始步号 17")');
        assert.deepEqual(await cdp.eval('window.scrubReads'),[1]);
        assert.equal(await cdp.eval('[...document.querySelectorAll(".swb button")].find(button=>button.textContent==="保存图片").disabled'),false);
        assert.equal(f.calls.filter(c => c.action === 'structureChunk' && c.args.path === largePath).length,2);
        await cdp.eval(`(() => {
            ${field('帧序号（从 1 开始）')}.value = '1';
            ${field('原始步号')}.value = '4';
        })()`);
    } finally { f.releaseTail(); }
    await frame(2, 17);
    assert.deepEqual(await cdp.eval('restoreScrubWorker(); window.scrubReads'),[1],
        'after manual navigation, finishing the index cannot queue the old link');
    assert.deepEqual(await cdp.eval(`[${field('帧序号（从 1 开始）')}.value,${field('原始步号')}.value]`),['1','4']);
    await button('下一帧');
    await frame(3, 29);
    assert.equal(f.calls.filter(c => c.action === 'structureStat' && c.args.path === largePath).length,2);
    assert.equal(await cdp.eval('document.querySelector(".swb-index-status").hidden'),true);
    console.log('PASS: rapid slider scrubbing coalesces requests while indexing; expired cursor recovers and indexes the final frame');

    assert.deepEqual(await cdp.eval('[...document.querySelectorAll(".swb-tool-group")].map(group => [group.firstElementChild.textContent,group.open])'),
        [['显示',true],['原子表',false],['编辑',false],['分析',false],['导出',false]]);
    assert.equal(await cdp.eval(`!!${field('结构背景')}.closest('.swb-view-controls')`),true);
    assert.deepEqual(await cdp.eval(`[...document.querySelectorAll('.swb-tool-group')][0].textContent.includes('成键与键长') &&
       [...document.querySelectorAll('.swb-tool-group')][0].textContent.includes('测量')`),true);
    await clickText('.swb summary','均方位移 (MSD)');
    await cdp.eval(`${field('坐标')}.parentElement.firstElementChild.dispatchEvent(new PointerEvent('pointerenter'))`);
    await wait('MSD context help appears for coordinate mode','!document.querySelector(".swb-context-help").hidden && document.querySelector(".swb-context-help").textContent.includes("跨周期")');
    await cdp.eval(`${field('坐标')}.parentElement.firstElementChild.dispatchEvent(new PointerEvent('pointerleave'))`);
    assert.equal(await cdp.eval('document.querySelector(".swb-context-help").hidden'),true);
    await set('元素筛选','Si');
    await cdp.eval(`${field('按元素')}.click()`);
    await button('计算 MSD');
    await wait('MSD progress completes with the default time step', 'document.querySelector(".swb-msd-status").textContent.includes("2 条曲线 · 3 帧 · 默认 1 fs/step")');
    await button('查看曲线');
    await wait('MSD plot displays a canvas', 'document.querySelector(".swb-msd-dialog").open && document.querySelector(".swb-msd-chart").clientWidth>0');
    await screenshot('04-msd');
    assert.equal(await cdp.eval('new Set([...document.querySelectorAll(".swb-msd-swatch")].map(n=>getComputedStyle(n).borderTopColor)).size'),2);
    await click('.swb-msd-selection input');
    await button('导出选中曲线 DAT');
    await wait('selected curve exported as DAT', 'window.fixture.saves.length === 7');
    const msd = (await saves())[6];
    assert.match(msd.name,/-msd\.dat$/);
    assert.match(msd.text,/time_fs\telement_Si_total_A2/);
    assert.deepEqual(msd.text.trim().split('\n').slice(-3).map(row => row.split('\t').map(Number).map(n=>+n.toFixed(10))),
        [[0,0],[13,9],[25,30]]);
    await button('关闭图表');
    await set('整体漂移修正','mean');
    await button('计算 MSD');
    await wait('drift-corrected analysis finishes','document.querySelector(".swb-msd-status").textContent.includes("2 条曲线")');
    await button('查看曲线');
    assert.match(await cdp.eval('document.querySelector(".swb-msd-dialog").textContent'),/去除整体平均位移/);
    await button('关闭图表');
    console.log('PASS: MSD worker, elapsed time, selectable curves and Origin-ready DAT');
    await clickText('.swb summary', '原子外观');
    await set('结构背景','custom');
    await set('自定义背景色','#baccde');
    const colorImage = await canvasImage();
    await set('全部原子大小 (%)',190);
    assert.notEqual(await canvasImage(), colorImage);
    await cdp.eval(`(() => {const node=${field('全部原子大小 (%)')}; node.value='265.5'; node.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));})()`);
    assert.equal(await cdp.eval(`${field('全部原子大小 (%)')}.valueAsNumber`),265.5);
    const beforeAppearanceTop=await canvasTop();
    await set('全部原子大小 (%)',701);
    assert.equal(await canvasTop(),beforeAppearanceTop,'appearance validation does not move the viewport');
    assert.equal(await cdp.eval(`${field('全部原子大小 (%)')}.valueAsNumber`),701,'invalid edit stays visible for correction');
    assert.equal(await cdp.eval(`${field('全部原子大小 (%)')}.getAttribute('aria-invalid')`),'true');
    await set('全部原子大小 (%)',160);
    await set('元素外观','Si');
    await cdp.eval(`(() => {const node=${field('元素大小 (%)')}; node.value='172.5'; node.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await set('元素外观','O');
    await set('元素外观','Si');
    assert.equal(await cdp.eval(`${field('元素大小 (%)')}.valueAsNumber`),172.5);
    await set('颜色选择器','#19eeab');
    assert.ok(await cdp.eval('[...document.querySelectorAll(".swb-legend-list li")].find(li => li.textContent.startsWith("Si")).firstElementChild.style.backgroundColor.includes("25, 238, 171")'));
    await clickText('.swb summary','晶胞线框');
    await button('恢复线框默认'); await set('线宽 (px)',4);
    await cdp.eval('window.fixture.sampleImageColor=[66,97,129]');
    await clickText('.swb summary', '导出结构图片');
    await set('图片分辨率',1);
    await button('保存图片');
    // Capture at a wider viewport only after the asynchronous export has finished.
    await wait('opaque PNG captured', 'window.fixture.images.length === 1');
    await screenshot("17-image-export", ".swb-image-export", true);
    if (screenshotDir) await cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    await cdp.eval(`${field('透明背景')}.click()`);
    await button('保存图片');
    await wait('transparent PNG captured', 'window.fixture.images.length === 2');
    await set('图片格式','tiff');
    await button('保存图片');
    await wait('transparent TIFF captured', 'window.fixture.images.length === 3');
    await cdp.eval(`${field('透明背景')}.click()`);
    await button('保存图片');
    await wait('opaque TIFF captured', 'window.fixture.images.length === 4');
    const images = await cdp.eval('window.fixture.images');
    assert.deepEqual(images[0].pixel, [186,204,222,255]);
    assert.equal(images[1].pixel[3], 0);
    assert.ok(images[0].foregroundPixels>0,'the default wire color on a bright background is painted');
    assert.ok(images[1].foregroundPixels>=images[0].foregroundPixels*.97,'transparency preserves the displayed wire color apart from antialiased edges');
    await cdp.eval('delete window.fixture.sampleImageColor');
    assert.equal(images[2].channels, 4); assert.equal(images[2].alpha, 2); assert.equal(images[2].pixel[3], 0);
    assert.equal(images[3].channels, 3); assert.deepEqual(images[3].pixel, [186,204,222]);
    for (const im of images) assert.deepEqual([im.width, im.height], [images[0].width, images[0].height]);
    const runningMsd=`Object.keys(localStorage).filter(key=>key.startsWith("rdt.structure.job.")).map(key=>JSON.parse(localStorage.getItem(key))).find(job=>job.kind==="MSD" && job.status==="running")`;
    await cdp.eval(`(() => {
        const post=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(data,...args) {
            if (data.action!=="msd") return post.call(this,data,...args);
            Worker.prototype.postMessage=post;
        };
    })()`);
    await button('计算 MSD');
    await wait('MSD task starts before workbench is closed', `!!(${runningMsd})`);
    const runningJob=await cdp.eval(runningMsd);
    await button('关闭工作台');
    await wait('closing the workbench records an analysis as cancelled',
        `JSON.parse(localStorage.getItem(${q('rdt.structure.job.'+runningJob.id)}))?.status==="cancelled"`);
    console.log('PASS: size and color controls repaint, and PNG/TIFF preserve or remove the viewport background as selected');
    await listing();
    await clickText('#fileList .open .fileName', 'crowded.extxyz');
    await wait('dense cell loaded', 'document.querySelector(".swb-frame-label")?.textContent.includes("3200 个原子")');
    await set('显示模式','atoms');
    await clickText('.swb summary','周期镜像与超胞');
    await setImageRadius('a',1);
    const singleAxis = await canvasImage();
    await setImageRadius('b',1);
    assert.match(await cdp.eval('document.querySelector(".swb-tool-group").textContent'), /额外显示 8 个晶胞.*3000 \/ 3200/);
    assert.notEqual(await canvasImage(),singleAxis);
    await clickText('.swb summary','晶胞线框');
    const defaultLines = await canvasImage();
    await set('原胞线条颜色','#ff32a2'); await set('线宽 (px)',4); await set('不透明度 (%)',42);
    const customLines = await canvasImage();
    await screenshot("18-cell-appearance", null, true);
    assert.notEqual(customLines, defaultLines);
    await cdp.eval(`${field('显示晶胞')}.click()`);
    assert.notEqual(await canvasImage(),customLines);
    await atomTableTab();
    const carbonGroup='[data-element-group="C"]';
    await wait('large atom group uses its first page', 'document.querySelectorAll(".swb-atom-table tbody tr").length===40');
    await cdp.eval('window.fixture.rowBeforeSelect=document.querySelector(".swb-atom-table tbody tr");');
    await click(carbonGroup+' > summary > input');
    assert.equal(await cdp.eval('document.querySelector(".swb-atom-element-count").textContent'),'已选 3200 / 3200');
    assert.equal(await cdp.eval('window.fixture.rowBeforeSelect===document.querySelector(".swb-atom-table tbody tr")'),true,'checking a large group keeps the existing row nodes');
    await click(carbonGroup+' [data-table-focus="next:C"]');
    assert.ok(await cdp.eval('document.querySelector("[data-atom-check=\\"40\\"]:checked")!==null'));
    await click('[data-atom-check="40"]');
    assert.equal(await cdp.eval('document.querySelector(".swb-atom-element-count").textContent'),'已选 3199 / 3200');
    assert.ok(await cdp.eval('document.querySelector(".swb-atom-element-heading input").indeterminate'));
    await click('.swb-atom-table button[title="取消勾选所有原子"]');
    await cdp.eval('delete window.fixture.rowBeforeSelect');
    await click('[data-atom-check="41"]');
    await click(carbonGroup+' > summary > strong');
    await button('保存会话');
    await button('关闭工作台');
    await cdp.eval('openStructure('+q(sid)+','+q(crowdedPath)+',"extxyz")');
    await restoreQuick();
    await wait('atom table group state restored','document.querySelector(".swb-status")?.textContent.includes("已恢复")');
    assert.equal(await cdp.eval('document.querySelector('+q(carbonGroup)+').open'),false);
    await click(carbonGroup+' > summary > strong');
    await wait('saved atom table page restored','document.querySelector('+q('[data-atom-check="41"]:checked')+')!==null');
    await button('关闭工作台');
    console.log('PASS: dense mirrors, cell style repaint, and persistent grouped selection across 3,200 paged atoms');

    await listing();
    await clickText('#fileList .open .fileName','outside.extxyz');
    await wait('outside fixture loaded','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:1760,height:900,deviceScaleFactor:1,mobile:false});
    await button('适应窗口');
    await clickText('.swb summary','成键与键长');
    await set('成键方式','direct');
    assert.match(await cdp.eval('document.querySelector(".swb-view-info").textContent'),/0 个推断键/);
    await clickText('.swb summary','周期镜像与超胞');
    await cdp.eval(`${field('回卷到原胞（仅显示）')}.click()`);
    assert.match(await cdp.eval('document.querySelector(".swb-view-info").textContent'),/1 个推断键/);
    assert.match(await cdp.eval('document.querySelector(".swb-tool-group").textContent'),/回卷 1 个原子/);
    await chooseAtom();
    assert.equal((await xyz())[0],10.5,'display-only wrap preserves editable Cartesian coordinate');
    await clickText('.swb summary','键外观');
    const standardBond = await canvasImage();
    await set('键着色','uniform'); await set('键颜色','#ed24a1'); await set('键宽度 (%)',270); await set('键样式','dash');
    assert.ok((await canvasImage())!==standardBond,'dash, width and uniform color change the wrapped bond');
    const customBond = await canvasImage();
    await set('键不透明度 (%)',0);
    assert.ok((await canvasImage())!==customBond,'zero overall bond opacity hides the wrapped bond');
    await clickText('.swb summary','材质与光照');
    await set('表面材质','flat');
    await screenshot('75-bonds-and-measurement', null, true);
    const flat = await canvasImage();
    await screenshot("20-materials", null, true);
    await set('表面材质','metal'); await set('光照方向','right'); await set('光照强度 (%)',94);
    assert.ok((await canvasImage())!==flat,'metal and directional light change the atom shading');
    await set('原子不透明度 (%)',0);
    await set('键不透明度 (%)',72);
    for (const style of ['cylinder','solid','dash']) {
        await set('键样式',style);
        await set('表面材质','flat');
        const flatBond=await canvasImage();
        await set('表面材质','metal');
        const litBond=await canvasImage();
        assert.notEqual(litBond,flatBond,style+' responds to material with atoms transparent');
        await set('光照方向','front');
        assert.notEqual(await canvasImage(),litBond,style+' responds to the light direction');
        await set('光照方向','right');
    }
    const withoutBondShadow=await canvasImage();
    await cdp.eval(`${field('投影阴影')}.click()`);
    assert.notEqual(await canvasImage(),withoutBondShadow,'only the visible bond casts a shadow');
    await set('原子不透明度 (%)',100);
    await set('键不透明度 (%)',0);
    await set('小数位数',3);
    await button('导出');
    await wait('wrapped view exports the original frame','window.fixture.saves.length === 8');
    const savedOutside = (await saves())[7].text;
    assert.match(savedOutside,/Si\s+10\.500\s+2\.500\s+3\.500\s+1 F F F/);
    await button('关闭工作台');
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    console.log('PASS: display wrapping preserves original export and fixed flags; material and bond appearance controls paint');

    await listing(); await openSource(); await frame(1,4);
    await cdp.eval(`(${field('全部原子大小 (%)')}.labels[0].firstElementChild).dispatchEvent(new PointerEvent('pointerenter'))`);
    await wait('display help tooltip', 'document.querySelector(".swb-context-help").textContent.includes("默认大小")');
    await cdp.eval(`(${field('全部原子大小 (%)')}.labels[0].firstElementChild).dispatchEvent(new PointerEvent('pointerleave'))`);
    await set('帧序号（从 1 开始）',2); await button('跳转'); await frame(2,17);
    await chooseAtom();
    await set('全部原子大小 (%)',220); await set('每帧步数',14);
    await button('保存会话');
    await button('关闭工作台'); await listing(); await openSource(); await frame(1,4);
    assert.equal(await cdp.eval(`${field('全部原子大小 (%)')}.valueAsNumber`),100);
    await restoreQuick();await frame(2,17);
    await wait('saved session restored','document.querySelector(".swb-status").textContent.includes("已恢复")');
    assert.equal(await cdp.eval(`${field('全部原子大小 (%)')}.valueAsNumber`),220);
    assert.equal(await cdp.eval(`${field('每帧步数')}.valueAsNumber`),14);
    assert.equal(await cdp.eval(`${field('原子序号（从 1 开始）')}.valueAsNumber`),1);
    await button('会话管理'); await set('会话名称','论文视图'); await button('保存命名会话');
    await button('关闭会话管理'); await set('全部原子大小 (%)',150);
    await button('会话管理'); await button('恢复所选会话');
    await wait('named view restores its own style',`${field('全部原子大小 (%)')}.valueAsNumber === 220`);
    await screenshot("21-saved-view", null, true);
    await button('复制当前帧'); await chooseAtom();
    await set('X',4.25); await button('预览原子修改'); await button('应用修改');
    await set('X',4.5); await button('预览原子修改'); await button('应用修改');
    await button('关闭工作台'); await listing(); await openSource(); await frame(1,4);
    await button('会话管理'); await wait('automatic draft is present','[...document.querySelectorAll(".swb-session-dialog button")].some(b=>b.textContent==="恢复编辑副本" && !b.disabled)');
    assert.ok(await cdp.eval(field('恢复点')+'.options.length >= 2'));
    await cdp.eval(field('恢复点')+'.selectedIndex = 1');
    await button('恢复编辑副本');
    await wait('automatic draft restored','document.querySelector(".swb-status").textContent.includes("已恢复自动保存")');
    await chooseAtom(); assert.equal((await xyz())[0],4.25);
    await button('返回轨迹');
    console.log('PASS: display tooltip and reopening a saved frame, styles, selected atom, and analysis parameters');

    await clickText('.swb-feature-guide summary','查看全部功能');
    await set('查找功能','续跑');
    await cdp.eval(field('查找功能')+'.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}))');
    assert.equal(await cdp.eval('document.querySelector(".swb-batch-export").open'),true);
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-feature-entry:not([hidden])").length'),1);
    await set('文件名前缀','stru','.swb-batch-export');
    await set('起始帧序号',2); await set('结束帧序号',3);
    await set('格式','poscar'); await set('保存位置','local');
    await button('导出帧范围'); await wait('batch conversion review','!document.querySelector(".swb-batch-export .swb-review").hidden');
    await button('确认批量导出');
    await wait('native local batch names','window.fixture.batches.length === 1');
    const batch = await cdp.eval('window.fixture.batches[0]');
    assert.deepEqual(batch.map(file => file.name),['stru-2.vasp','stru-3.vasp']);
    assert.notEqual(batch[0].text,batch[1].text);
    await set('范围依据','steps'); await set('起始原始步号',16); await set('结束原始步号',30);
    await set('保存位置','remote');
    await button('导出帧范围'); await wait('remote batch review','!document.querySelector(".swb-batch-export .swb-review").hidden');
    await screenshot("22-batch-export", ".swb-batch-export .swb-review", true);
    await button('确认批量导出');
    const batchAvailable = '!document.querySelector(".swb-batch-export button[type=submit]").disabled';
    await wait('remote batch completed',`document.querySelector(".swb-batch-export [role=status]").textContent.includes("已导出 2") && ${batchAvailable}`);
    assert.equal(f.files.get(root+'/stru-2.vasp'),batch[0].text);
    assert.equal(f.files.get(root+'/stru-3.vasp'),batch[1].text);
    await button('导出帧范围'); await wait('conflict batch review','!document.querySelector(".swb-batch-export .swb-review").hidden');
    await button('确认批量导出');
    await wait('conflicts remain untouched',`document.querySelector(".swb-batch-report textarea").value.includes("跳过同名\\tstru-3.vasp") && ${batchAvailable}`);
    await set('文件名前缀','resume','.swb-batch-export'); await set('范围依据','frames');
    await set('起始帧序号',1); await set('结束帧序号',3);
    await button('导出帧范围'); await wait('interrupted batch review','!document.querySelector(".swb-batch-export .swb-review").hidden');
    await button('确认批量导出');
    await wait('export pauses on simulated disconnect','document.querySelector(".swb-batch-export [role=status]").textContent.includes("连接中断，批次已暂停")');
    assert.ok(f.files.get(root+'/resume-1.vasp'));
    assert.equal(f.files.has(root+'/resume-3.vasp'),false);
    await button('关闭工作台'); await listing(); await openSource(); await frame(1,4);
    await cdp.eval('document.querySelector(".swb-batch-export").open = true');
    await wait('last batch remains resumable after reopening','document.querySelector(".swb-batch-checkpoint").textContent.includes("2 个文件")');
    await button('续跑上次批量导出');
    await wait('resume writes the two pending files','document.querySelector(".swb-batch-export [role=status]").textContent.includes("已导出 2")');
    assert.deepEqual(exports().filter(row=>row.name.startsWith('resume-')).map(row=>row.name),
        ['resume-1.vasp','resume-2.vasp','resume-2.vasp','resume-3.vasp']);
    console.log('PASS: named local frame batch and equivalent remote step-range exports');

    await clickText('.swb summary','结构与轨迹对比'); await button('打开结构对比');
    await set('A 帧序号',1); await set('B 帧序号',3); await button('载入对比');
    await wait('comparison matches the trajectory atoms','document.querySelector(".swb-compare .swb-measure").textContent.includes("已匹配 2")');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-compare-pane:not([hidden]) canvas").length'),2);
    await click('.swb-compare-table tbody button');
    await button('用高亮原子对齐');
    await wait('reference alignment labeled','document.querySelector(".swb-compare .swb-measure").textContent.includes("参考原子对齐")');
    await button('导出位移表 DAT');
    await wait('displacement table DAT','window.fixture.saves.at(-1)?.text.includes("A_ordinal")');
    await set('对齐方式','coordinates');
    const comparisonCleared = 'document.querySelector(".swb-compare-stage").hidden && document.querySelector(".swb-compare-data").hidden && [...document.querySelectorAll(".swb-compare-data button")].find(button=>button.textContent==="导出位移表 DAT").disabled';
    assert.equal(await cdp.eval(comparisonCleared),true,'changed alignment invalidates the canvas and any previous export');
    await button('载入对比');
    await wait('comparison reloads with the requested alignment','document.querySelector(".swb-compare .swb-measure").textContent.includes("原始坐标")');
    await screenshot("23-comparison-split", null, true);
    await set('布局','overlay');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-compare-pane:not([hidden]) canvas").length'),1);
    await screenshot("24-comparison-overlay", null, true);
    await set('B 来源','remote');
    assert.equal(await cdp.eval(comparisonCleared),true,'switching the source invalidates the comparison immediately');
    await set('对比路径','SrTiO3.vasp'); await set('B 帧序号',1);
    await button('载入对比');
    await wait('external structure side reads independently','document.querySelector(".swb-compare .swb-measure").textContent.includes("B 5")');
    await cdp.eval(field('对比路径')+'.dispatchEvent(new Event("change",{bubbles:true}))');
    assert.equal(await cdp.eval(comparisonCleared),false,'committing a previously entered path does not clear a fresh result');
    f.deferTail();
    try {
        await set('对比路径','XDATCAR.large');
        await cdp.eval(field('按顺序配对')+'.click()');
        await set('B 帧序号',3); await button('载入对比');
        await wait('second trajectory exposes a partial index','document.querySelector(".swb-compare-index").textContent.includes("B 已就绪 2 帧")');
        await wait('requested B frame waits without blocking the comparison','document.querySelector(".swb-compare .swb-measure").textContent.includes("等待 B 索引第 3 帧")');
        await set('A 帧序号',3);
        await cdp.eval(`(() => {
            const post = Worker.prototype.postMessage;
            Worker.prototype.postMessage = function(data,...args) {
                if (data.action !== 'nearestStep') return post.call(this,data,...args);
                Worker.prototype.postMessage = post;
                window.fixture.releaseCompareStep = () => post.call(this,data,...args);
            };
        })()`);
        await set('帧联动','step');
        await wait('linked comparison submits a match during indexing','typeof window.fixture.releaseCompareStep==="function"');
    } finally { f.releaseTail(); }
    await wait('B finishes indexing while the match is pending','document.querySelector(".swb-compare-index").textContent.includes("B 已就绪 3 帧 · 索引完成")');
    await cdp.eval('window.fixture.releaseCompareStep()');
    await wait('comparison uses the last B frame as soon as the match returns','document.querySelector(".swb-compare .swb-measure").textContent.includes("已匹配 2") && document.querySelector(".swb-compare-match").textContent.includes("实际步号 29")');
    await set('A 帧序号',1);
    await wait('step linking selects B by original step','document.querySelector(".swb-compare-match").textContent.includes("实际步号 4")');
    await set('帧联动','time');
    await wait('time link enabled','document.querySelector(".swb-compare-match").textContent.includes("0 fs")');
    await set('A 步长 (fs/step)',2); await set('A 帧序号',2);
    await wait('time linking uses physical elapsed time and the nearest B sample','document.querySelector(".swb-compare-match").textContent.includes("26 fs") && document.querySelector(".swb-compare-match").textContent.includes("29")');
    await button('关闭结构对比');
    await button('打开结构对比');
    assert.equal(await cdp.eval(comparisonCleared),true,'a reopened dialog starts without the previous comparison');
    await button('关闭结构对比');
    console.log('PASS: trajectory split and overlay views and same-server comparison file');

    await clickText('.swb summary','均方位移 (MSD)');
    await button('计算 MSD'); await wait('MSD current session result','document.querySelector(".swb-msd-status").textContent.includes("条曲线")');
    await button('查看曲线'); await button('拟合扩散系数');
    await wait('diffusion fit readout','document.querySelector(".swb-msd .swb-fit-result").textContent.includes("D =")');
    await button('导出选中曲线 DAT');
    await wait('MSD export includes the fit','window.fixture.saves.at(-1)?.text.includes("Diffusion fit")');
    async function exportAnalysisSvg(panel,name,label) {
        const section=panel+' dialog[open] .rdt-figure-export';
        await cdp.eval(`(() => { const box=document.querySelector(${q(section)});box.open=true;box.querySelector('select').value='svg'; })()`);
        await click(section+' button');
        await wait('scientific SVG saved for '+name,`window.fixture.saves.at(-1)?.name.endsWith(${q('-'+name+'.svg')})`);
        assert.match((await saves()).at(-1).text,label);
        await click(section+' .rs-studio-open');
        await wait('studio embedded in '+name,'document.querySelector("dialog.rs-studio[open] img")?.naturalWidth===1440');
        await click('dialog.rs-studio [data-rs=close]');
        await wait(name+' remains open','!document.querySelector("dialog.rs-studio") && !!document.querySelector('+q(panel+' dialog[open]')+')');
    }
    async function verifyTemplate(panel,name,label,alternate) {
        const section=panel+' .rdt-analysis-presets';
        const expected=await cdp.eval(field(label)+'.value');
        await cdp.eval(`(() => {const box=document.querySelector(${q(section)});box.open=true;box.querySelector('input').value=${q(name)};})()`);
        await clickText(section+' button','保存模板');
        await set(label,alternate);
        await clickText(section+' button','应用模板');
        assert.equal(await cdp.eval(field(label)+'.value'),expected);
    }
    await screenshot("25-msd-fit", ".swb-msd dialog", true);
    await exportAnalysisSvg('.swb-msd','msd',/均方位移.*拟合/s);
    await button('关闭图表');
    await verifyTemplate('.swb-msd','扩散拟合','步长 (fs/step)',9);
    await clickText('.swb summary','径向分布与配位统计 (RDF)');
    await set('元素对（中心–邻居）','Si-O'); await set('最大半径',1.8); await set('配位截断',1.5);
    await set('比较的帧区间（可选）',warmup+': 1-2\n'+steady+': 3-3');
    await button('计算 RDF');
    await wait('RDF summary and curve','document.querySelector(".swb-rdf dialog[open] .swb-fit-result")?.textContent.includes("平均配位数")');
    assert.equal(await cdp.eval(`(() => {
        const result=document.querySelector('.swb-rdf dialog[open]');
        const footer=result.querySelector('.rdt-result-footer'),body=result.querySelector('.rdt-result-body');
        const before=footer.getBoundingClientRect();
        body.scrollTop=body.scrollHeight;
        const after=footer.getBoundingClientRect();
        body.scrollTop=0;
        return before.top===after.top && after.bottom<=innerHeight && after.height>0;
    })()`),true);
    assert.match(await cdp.eval('document.querySelector(".swb-rdf dialog .swb-fit-result").textContent'),new RegExp(warmup+'.*'+steady));
    await screenshot("26-rdf", ".swb-rdf dialog", true);
    await cdp.eval(`(() => {
        const plot = document.querySelector('.swb-rdf .swb-msd-chart'), {left,top,width,height} = plot.getBoundingClientRect();
        plot.dispatchEvent(new PointerEvent('pointermove',{clientX:left+width/2,clientY:top+height/2}));
    })()`);
    assert.match(await cdp.eval('document.querySelector(".swb-rdf .swb-msd-readout").textContent'),new RegExp('Å.*'+warmup+'.*'+steady));
    await button('导出 RDF DAT'); await wait('RDF DAT','window.fixture.saves.at(-1)?.name.endsWith("-rdf.dat")');
    assert.match((await saves()).at(-1).text,/Maximum radius=1\.8 Å; bins=100/);
    await button('导出配位统计 DAT'); await wait('coordination DAT','window.fixture.saves.at(-1)?.name.endsWith("-coordination.dat")');
    await exportAnalysisSvg('.swb-rdf','rdf',new RegExp('径向分布函数.*'+warmup,'s'));
    await button('关闭 RDF 图表');
    await verifyTemplate('.swb-rdf','径向分布','最大半径',1.4);
    await button('关闭工作台');
    console.log('PASS: MSD fit and RDF through worker, with DAT, SVG and parameter template restore');

    await listing(); await clickText('#fileList .open .fileName','SrTiO3.vasp');
    await wait('symmetry source rendered','document.querySelector(".swb-frame-label")?.textContent.includes("5 个原子")');
    await clickText('.swb summary','空间群与标准晶胞'); await button('识别空间群');
    await wait('offline WASM space group 221','document.querySelector(".swb-symmetry [role=status]").textContent.includes("221")');
    await wait('space-group symbol and number are visible in the preview',`/P\\s*m\\s*-3\\s*m.*221/.test(document.querySelector('.swb-standard-dialog[open] .swb-standard-symmetry').innerText)`);
    await set('预览晶胞','primitive');
    await wait('primitive cell preview','document.querySelector(".swb-standard-dialog[open] .swb-measure").textContent.includes("5 个原子")');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-standard-stage canvas").length'),3);
    assert.match(await cdp.eval('document.querySelector(".swb-standard-matrix").textContent'),/晶格基变换矩阵/);
    await screenshot("27-standard-cell", ".swb-standard-stage", true);
    await button('导出所选晶胞');
    await wait('standardized cell export','window.fixture.saves.at(-1)?.name === "SrTiO3-standard-primitive.vasp"');
    await button('关闭工作台');
    console.log('PASS: bundled crystal symmetry and standard primitive cell preview/export');

    await listing(); await openSource(); await frame(1,4);
    await button('下一帧'); await frame(2,17);
    await openAtomCriteria();
    await set('选择元素','Si');
    await set('原子属性','displacement');
    await set('位移参考帧',1);
    await button('计算原子属性');
    await wait('displacement histogram ready','!document.querySelector(".swb-selection-hist").hidden');
    await set('属性最小值',2.5);await button('应用原子选择条件');
    await wait('displacement histogram and one matching silicon atom','document.querySelector(".swb-particle-selection [role=status]").textContent.includes("当前帧匹配 1 个") && !document.querySelector(".swb-selection-hist").hidden');
    assert.equal(await cdp.eval('document.querySelector(".swb-particle-key").hidden'),false);
    await set('选择集名称','迁移 Si');
    await button('保存选择集');
    await wait('named particle group saved','document.querySelector(".swb-particle-selection [role=status]").textContent.includes("已保存选择集")');
    await cdp.eval(`${field('锁定色标范围')}.click()`);
    await set('色标下限',0); await set('色标上限',8);
    await set('选择集名称','跨帧位移'); await set('保存方式','rule'); await button('保存选择集');
    await button('上一帧'); await frame(1,4);
    await wait('rule reruns on the reference frame and retains the fixed color scale',
        'document.querySelector(".swb-particle-key").textContent.includes("0–8 Å · 已锁定") && document.querySelector(".swb-particle-selection [role=status]").textContent.includes("为空")');
    await button('下一帧'); await frame(2,17);
    await wait('same rule selects Si again','document.querySelector(".swb-particle-selection [role=status]").textContent.includes("1 个原子 · 随帧筛选")');
    await chooseAtom();
    assert.match(await cdp.eval('document.querySelector(".swb-selection-pick").textContent'),/ID 1 · 位移 3 Å · 已入选/);
    await screenshot("28-attribute-colors", ".swb-selection-pick", true);
    await button('关闭工作台'); await listing(); await openSource(); await frame(1,4);
    await button('下一帧'); await frame(2,17);
    await openAtomCriteria();
    await set('已保存选择集','迁移 Si'); await button('载入选择集');
    await button('将选择集用于轨迹线');
    await set('轨迹起始帧',1); await set('轨迹结束帧',3);
    await button('绘制迁移轨迹');
    await wait('trajectory lines cover the selected group across all frames','document.querySelector(".swb-trajectory-paths [role=status]").textContent.includes("1 个原子 · 3 个采样帧")');
    await screenshot("29-paths", ".swb-trajectory-paths", true);
    await button('导出轨迹 DAT');
    await wait('trajectory line export completed','window.fixture.saves.at(-1)?.name.endsWith("-paths.dat")');
    const paths = (await saves()).at(-1).text;
    await set('高亮轨迹原子',0);
    assert.equal(await cdp.eval(`${field('高亮轨迹原子')}.selectedOptions[0].textContent`),'Si · ID 1');
    await set('轨迹采样间隔',2);
    assert.match(await cdp.eval('document.querySelector(".swb-trajectory-paths .swb-result-context").textContent'),/上一次计算的参数/);
    await cdp.eval(`(() => {
        const original = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(data,...args) {
            if (data.chunk != null && data.buffer) {
                Worker.prototype.postMessage = original;
                [...document.querySelectorAll('.swb-trajectory-paths button')]
                    .find(button=>button.textContent === '取消轨迹读取').click();
            }
            return original.call(this,data,...args);
        };
    })()`);
    await button('绘制迁移轨迹');
    await wait('cancellation retains the previous result','document.querySelector(".swb-trajectory-paths [role=status]").textContent.includes("保留上一次轨迹结果")');
    const before = (await saves()).length;
    await button('导出轨迹 DAT');
    await wait('cancelled retry keeps the previous export',`window.fixture.saves.length === ${before+1}`);
    assert.equal((await saves()).at(-1).text,paths);
    assert.match(paths,/Frames 1–3; stride=1; frames read=3/);
    assert.match(paths,/1\t4\t1\tSi/);
    assert.match(paths,/3\t29\t1\tSi/);
    assert.doesNotMatch(paths,/\tO\t/);
    await button('关闭工作台');
    console.log('PASS: fixed color scale and dynamic rule across frames, persistent named selection, and retained trajectory DAT after cancellation');

    await exerciseSurface();

    f.files.set(outcarPath,testOutcar);f.files.set(oszicarPath,testOszicar);
    f.files.set(altOutcar,testOutcar.replace('temperature 280 K','temperature 380 K'));
    f.files.set(refOutcar,testOutcar.replace('POTIM = 2.5','POTIM = 4'));
    await cdp.eval(`import('/structure/case-overview.mjs').then(({rememberCase})=>rememberCase(localStorage,${q(sid)},${q(refFolder)},{pinned:true,lastPath:${q(altOutcar)}}))`);
    f.files.set(linkPath,linkedXdatcar);
    await cdp.eval(`loadDir(${q(sid)},${q(root)},false,true)`);
    await listing();
    await cdp.eval(`openFile(${q(sid)},${q(outcarPath)})`);
    await wait('ordinary remote OUTCAR opens a bounded preview before analysis',
        '!!document.querySelector("#analysisBtn")&&readState.length===65536&&readState.offset+readState.length===readState.size&&readState.offset>0');
    await click('#readerBack');await listing();
    f.deferTail();
    const vbutton = label => clickText('.vout button',label);
    const vfield = label => `([...document.querySelectorAll('.vout label')].find(n=>n.firstElementChild?.textContent===${q(label)})?.control)`;
    const vset = (label,value) => cdp.eval(`(() => {
        const field=${vfield(label)}; if (!field || field.disabled) throw Error('Unavailable control');
        field.value=${q(String(value))}; field.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await clickText('#logs button','打开算例主页');
    await wait('case groups are visible','document.querySelectorAll(".rdt-case-grid section").length===4');
    await screenshot("32-cases", null, true);
    await vbutton('置顶到首页');
    try {
        await vbutton('分析 OUTCAR');
        await wait('VASP chart renders before the last read finishes',
            'document.querySelector(".vout-meta")?.textContent.includes("VASP 5.4.4") && document.querySelector(".vout-chart > .vout-caption")?.textContent.includes("2.5 fs/step")');
        assert.match(await cdp.eval('document.querySelector(".vout-status").textContent'),/正在索引/);
    } finally { f.releaseTail(); }
    await wait('all three OUTCAR records indexed','document.querySelector(".vout-status").textContent.includes("已读取 3 步")');
    assert.equal(await cdp.eval(vfield('横坐标')+'.value'),'ps');
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:960,height:700,deviceScaleFactor:1,mobile:false});
    await wait('narrow VASP plot is visible above the fold',
        '(() => {const r=document.querySelector(".vout-chart > .vout-plot").getBoundingClientRect();return r.top<370 && innerHeight-r.top>280 && r.width>485;})()');
    await clickText('.vout-aside [role=tab]','运行参数');
    assert.match(await cdp.eval('document.querySelector(".vout-aside .rdt-pane.is-active").innerText'),/POTIM/);
    await clickText('.vout-aside [role=tab]','区间统计');
    assert.match(await cdp.eval('document.querySelector(".vout-aside .rdt-pane.is-active").innerText'),/均值 ± 标准差/);
    await clickText('.vout-aside [role=tab]','当前步');
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await vbutton('导出 DAT');
    await wait('temperature DAT','window.fixture.saves.at(-1)?.name.endsWith("-vasp-temperature.dat")');
    const firstTemperature=(await saves()).at(-1).text;
    assert.match(firstTemperature,/^time_ps\tionic_step\ttemperature_K\n/);
    assert.equal(firstTemperature.split('\n')[2],'0.0025\t2\t');
    await vbutton('补读同目录 OSZICAR');
    await wait('verified OSZICAR matches only relevant steps','document.querySelector(".vout-meta").textContent.includes("OSZICAR 核对 2 步")');
    await vset('定位离子步',2); await vbutton('定位');
    assert.match(await cdp.eval('document.querySelector(".vout-readings").textContent'),/温度300 K/);
    await screenshot('05-vasp-outcar');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('VASP controls in English', 'document.querySelector(".vout").textContent.includes("Inspect source")');
    await screenshot('83-vasp-english', null, true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    assert.match(await cdp.eval('document.querySelector(".vout-aside .vout-panel .vout-caption").textContent'),/补充数据/);
    await vbutton('核对原文');
    await wait('OUTCAR and OSZICAR source details','document.querySelector(".vout-raw").textContent.includes("OSZICAR 第 2 行")');
    await screenshot("33-source-audit", ".vout-raw", true);
    await vbutton('关闭详情');
    await vbutton('压力与晶胞'); await vset('压力单位','GPa');
    assert.match(await cdp.eval('document.querySelector(".vout-readings").textContent'),/压力0\.6 GPa/);
    await vbutton('原子受力'); await vset('曲线内容','atomForce');
    await vbutton('生成原子曲线');
    await wait('only two source force blocks available','document.querySelector(".vout-atomic .vout-caption").textContent.includes("2 步有数据")');
    await vbutton('导出 DAT');
    await screenshot("34-force-history", ".vout-atomic", true);
    await wait('force DAT','window.fixture.saves.at(-1)?.name.endsWith("-vasp-atomForce.dat")');
    const forceDat=(await saves()).at(-1).text;
    assert.equal(forceDat.split('\n')[1],'0\t1\t1\t2\t2\t3');
    assert.equal(forceDat.split('\n')[2],'0.0025\t2\t\t\t\t');
    assert.equal(forceDat.split('\n')[3],'0.0075\t4\t1\t2\t2\t3');
    await vbutton('区间对比与漂移');
    await vset('A 终点 (ps)',0.0075);
    await wait('drift fit uses sampled physical time','document.querySelector(".vout-md-results").textContent.includes("-400")');
    await vbutton('导出区间统计 DAT');
    await wait('interval summary saved','window.fixture.saves.at(-1)?.name.endsWith("-vasp-md-intervals.dat")');
    await screenshot("35-md-statistics", ".vout-md-results", true);
    assert.match((await saves()).at(-1).text,/temperature_mean_K/);
    await vbutton('导出能量与拟合曲线 DAT');
    await wait('energy fits saved','window.fixture.saves.at(-1)?.name.endsWith("-vasp-md-drift.dat")');
    assert.equal((await saves()).at(-1).text.split('\n')[0],'time_ps\tionic_step\tETOTAL_eV\tETOTAL_fit_A_eV\tETOTAL_fit_B_eV');
    await vbutton('关闭区间对比');

    await vset('定位离子步',4); await vbutton('定位'); await vbutton('查看该步结构');
    await wait('OUTCAR geometry uses its original atom ids and exact force vector',
        'document.querySelector(".vout-geometry-dialog[open] .vout-atom-reading").textContent.includes("#2 O") && document.querySelector(".vout-geometry-dialog .vout-caption").textContent.includes("采用该步晶胞")');
    assert.match(await cdp.eval('document.querySelector(".vout-atom-reading").textContent'),/4 \/ 0 \/ 0 eV\/Å/);
    await vbutton('关闭结构预览'); await vbutton('原子力与磁矩表');
    await wait('atom table repeats the original numbering','document.querySelector(".vout-table tbody")?.textContent.includes("1Si")');
    await vbutton('#1');
    await wait('atom table links the original selection to the geometry preview','document.querySelector(".vout-geometry-dialog[open] .vout-atom-reading").textContent.includes("#1 Si")');
    await screenshot("36-vasp-atom-view", ".vout-geometry-dialog", true);
    await vbutton('关闭结构预览'); await vbutton('单步 SCF 曲线');
    await wait('electronic iterations stay separate','document.querySelector(".vout-dialog[open] .vout-caption").textContent.includes("2 个电子迭代")');
    await screenshot('79-vasp-scf', null, true);
    await vbutton('导出单步 SCF DAT');
    await wait('SCF DAT','window.fixture.saves.at(-1)?.name.endsWith("-vasp-scf-4.dat")');
    assert.match((await saves()).at(-1).text,/4\t2\t-44\t/);
    await vbutton('关闭详情');
    await vset('横坐标','fs'); await vset('范围起点',1);
    await vbutton('关闭分析');
    await wait('analysis returns to the calculation homepage','!!document.querySelector(".rdt-case-grid")');
    await nav('概览');
    await wait('pinned case appears on the overview','document.querySelector("#casePins button")?.textContent.startsWith("fixture") && !!document.querySelector("#casePins button .rdt-symbol[data-glyph=pin]")');
    await wait('the overview shows the last inspected frame and direct resume','document.querySelector("#casePins article")?.innerText.includes("OUTCAR · 上次选中第 4 步") && !!document.querySelector("#casePins article button.small")');
    await click('#casePins button');
    await wait('the pinned case can resume its last analysis','[...document.querySelectorAll(".rdt-case button")].some(node=>node.textContent==="继续上次分析")');
    await vbutton('继续上次分析');
    await wait('large OUTCAR reopens from its persisted index','document.querySelector(".vout-status")?.textContent.includes("已复用索引")');
    assert.equal(await cdp.eval(vfield('横坐标')+'.value'),'fs');
    assert.equal(await cdp.eval(vfield('范围起点')+'.value'),'1');
    assert.equal(await cdp.eval(vfield('定位离子步')+'.value'),'4');

    f.files.set(outcarPath,testOutcar+outcarStep(5,true,345));
    await wait('running OUTCAR appends automatically','document.querySelector(".vout-status")?.textContent.includes("已索引追加部分 · 已读取 4 步")',16000);
    assert.equal(await cdp.eval(vfield('范围起点')+'.value'),'1');
    assert.equal(await cdp.eval(vfield('定位离子步')+'.value'),'4');

    await cdp.eval('document.querySelector(".vout .rdt-analysis-presets").open=true; document.querySelector(".vout input[aria-label=模板名称]").value="物理时间"');
    await vbutton('保存模板');
    await vset('横坐标','step'); await vbutton('应用模板');
    assert.equal(await cdp.eval(vfield('横坐标')+'.value'),'fs');

    await vbutton('多算例对比');
    const choice=path=>'.vout-compare button[data-compare-path="'+path+'"]';
    await wait('the pinned source is offered without typing a path',`!!document.querySelector(${q(choice(altOutcar))})`);
    await click(choice(altOutcar));
    await clickText('.vout-compare summary','浏览远程目录');
    await wait('remote folder selector loads directories','[...document.querySelectorAll(".vout-compare-choices button")].some(n=>n.textContent==="打开 reference")');
    await vbutton('打开 reference');
    await wait('remote folder selector lists its OUTCAR',`!!document.querySelector(${q(choice(refOutcar))})`);
    await click(choice(refOutcar));
    await vbutton('读取对比算例');
    await wait('three calculation segments compared and rendered','document.querySelectorAll(".vout-compare-summary tbody tr").length===3 && document.querySelector(".vout-comparison-plot").naturalWidth>0');
    assert.match(await cdp.eval('[...document.querySelectorAll(".vout-compare-segment")].at(-1).innerText'),/4 fs\/step.*有效点/s);
    await cdp.eval('[...document.querySelectorAll(".vout-compare-segment input")].at(-1).click()');
    await vset('对齐方式','ps'); await vbutton('导出对比 DAT');
    await wait('comparison table saved','window.fixture.saves.at(-1)?.name.endsWith("-vasp-comparison.dat")');
    const compared=(await saves()).at(-1).text;
    assert.ok(compared.includes(outcarPath) && compared.includes(altOutcar) && compared.includes('time_ps'));
    assert.equal(compared.includes(refOutcar),false);
    await cdp.eval('document.querySelector(".vout-compare .rdt-figure-export").open=true; document.querySelector(".vout-compare .rdt-figure-export select").value="svg"');
    await click('.vout-compare .rdt-figure-export button');
    await wait('editable comparison SVG saved','window.fixture.saves.at(-1)?.name.endsWith(".svg")');
    assert.match((await saves()).at(-1).text,/<svg[\s\S]*相对首步时间/);
    const pngCount=await cdp.eval('window.fixture.images.length');
    await wait('comparison SVG export completes','!document.querySelector(".vout-compare .rdt-figure-export button").disabled');
    await cdp.eval('(() => {const box=document.querySelector(".vout-compare .rdt-figure-export");box.querySelector("select").value="png";box.querySelector("input[type=checkbox]").checked=true;})()');
    await click('.vout-compare .rdt-figure-export button');
    await wait('comparison PNG renders through the application CSP',`window.fixture.images.length===${pngCount+1}`);
    const png=await cdp.eval('window.fixture.images.at(-1)');
    assert.equal(png.width,1600);assert.equal(png.height,940);assert.equal(png.pixel[3],0);
    await vbutton('关闭算例对比');

    await cdp.eval('document.querySelector(".vout .vout-link").open=true');
    await vset('轨迹路径','XDATCAR.link');
    await vbutton('定位到轨迹');
    await wait('OUTCAR step 4 matches XDATCAR configuration 2 geometrically','document.querySelector(".swb-status")?.textContent.includes("已匹配 OUTCAR 第 4 步 · XDATCAR 配置 2")',28000);
    await openAtomCriteria();
    await set('原子属性','force');await button('计算原子属性');
    await wait('linked XDATCAR colors from geometrically verified OUTCAR forces',
        'document.querySelector(".swb-particle-key").textContent.includes("eV/Å") && document.querySelector(".swb").innerText.includes("/fixture/OUTCAR · 第 1 段 · 离子步 4")');
    await set('原子属性','none');await tab('显示');
    f.files.set(linkPath,linkedXdatcar+'Direct configuration= 5\n.5 .5 .5\n.125 .125 .125\n');
    await cdp.eval(field('自动跟随轨迹')+'.click()');
    await wait('running XDATCAR appends automatically without changing the active frame',
        'document.querySelector(".swb-index-status")?.textContent.includes("已追加轨迹索引") && document.querySelector(".swb-frame-label")?.textContent.includes("2")',16000);
    assert.equal(await cdp.eval(field('帧序号（从 1 开始）')+'?.max'), '3');
    assert.equal(await cdp.eval(field('帧序号（从 1 开始）')+'?.value'), '1');
    await button('查看此帧 VASP 数据');
    await wait('selected configuration navigates back to the verified OUTCAR record','document.querySelector(".vout-status")?.textContent.includes("已匹配 XDATCAR 配置 2 · OUTCAR 第 4 步")',28000);
    assert.equal(await cdp.eval(vfield('定位离子步')+'.value'),'4');
    if (await cdp.eval('!!document.querySelector(".vout-geometry-dialog[open]")')) await vbutton('关闭结构预览');

    f.files.set(outcarPath,testOutcar.split('--- Iteration')[0]+outcarStep(1,true,650));
    await vbutton('更新数据');
    await wait('replaced OUTCAR starts a new index','document.querySelector(".vout-status")?.textContent.includes("源文件变化，已重建索引 · 已读取 1 步")');
    assert.equal(await cdp.eval(vfield('定位离子步')+'.value'),'1');
    await vbutton('关闭分析');
    await listing();
    console.log('PASS: VASP 5.4.4 analysis, verified OSZICAR, drift, case resume, live OUTCAR/XDATCAR, bidirectional frame links, comparison DAT/SVG, and templates');

    for (const [name,value] of Object.entries(electronicFiles)) f.files.set(name,value);
    await cdp.eval('openCase('+q(sid)+','+q(root)+')');
    await wait('electronic shortcut from the case homepage','[...document.querySelectorAll(".rdt-case button")].some(b=>b.textContent==="能带与态密度")');
    await clickText('.rdt-case button','能带与态密度');
    const ebutton=label=>clickText('.electronic button',label);
    const efield=label=>'[...document.querySelectorAll(".electronic label")].find(n=>n.firstElementChild?.textContent==='+q(label)+')?.control';
    const eset=(label,value)=>cdp.eval('(()=>{const n='+efield(label)+';n.value='+q(String(value))+';n.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await wait('joint plot loads using real structure worker','document.querySelector(".electronic-preview")?.naturalWidth>0 && document.querySelector(".electronic-summary").textContent.includes("所绘 k 路径")');
    assert.match(await cdp.eval('document.querySelector(".electronic-summary").textContent'),/2 条 DOS 曲线/);
    await clickText('.electronic summary','匹配计算文件');
    await wait('neighbor SCF source is found and labeled as a mesh','[...document.querySelectorAll(".electronic-remote-folder")].some(x=>x.querySelector("strong")?.textContent==="/fixture/scf" && x.textContent.includes("k 点网格"))');
    for (const [name,action] of [['DOSCAR','添加 DOS'],['OUTCAR','用作参考']])
        await cdp.eval('(()=>{const folder=[...document.querySelectorAll(".electronic-remote-folder")].find(x=>x.querySelector("strong").textContent==="/fixture/scf");const file=[...folder.querySelectorAll(".electronic-remote-file")].find(x=>x.firstElementChild.textContent==='+q(name)+');[...file.querySelectorAll("button")].find(x=>x.textContent==='+q(action)+').click();})()');
    await ebutton('读取数据');
    await wait('Fermi provenance and source check are visible','document.querySelector(".electronic").innerText.includes("0.95 eV · /fixture/scf/OUTCAR · 第 3 行") && document.querySelector(".electronic-source-check").innerText.includes("元素排列顺序不同")');
    assert.match(await cdp.eval('document.querySelector(".electronic-source-check").innerText'),/晶胞矢量不同/);
    const curveSet=(index,label,value)=>cdp.eval('(()=>{const row=[...document.querySelectorAll(".electronic-dos-curve")]['+index+'];row.open=true;const n=[...row.querySelectorAll("label")].find(x=>x.firstElementChild.textContent==='+q(label)+').control;n.value='+q(String(value))+';n.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await curveSet(0,'DOS 类型','projected');await curveSet(0,'投影元素','Si');await curveSet(0,'投影轨道','d');
    await curveSet(0,'DOS 自旋','up');await curveSet(0,'曲线颜色','#c45362');
    await curveSet(1,'DOS 类型','projected');await curveSet(1,'投影元素','O');await curveSet(1,'投影轨道','p');
    await curveSet(1,'DOS 自旋','down');
    await eset('DOS 归一化','atom');
    await clickText('.electronic summary','能带轨道投影');
    await eset('原子编号','2');await eset('轨道','p');
    await ebutton('读取 PROCAR 投影');
    await wait('projection successfully matches EIGENVAL','document.querySelector(".electronic").innerText.includes("PROCAR 投影已读取")');
    await ebutton('导出能带 DAT');
    await wait('energy and projection DAT saved','window.fixture.saves.at(-1)?.name.endsWith("-bands.dat")');
    assert.match((await saves()).at(-1).text,/energy_reference_eV=0\.95; source=\/fixture\/scf\/OUTCAR/);
    assert.match((await saves()).at(-1).text,/projection_orbital=p; projection_ions=2/);
    await ebutton('导出 DOS DAT');
    await wait('projected DOS saved','window.fixture.saves.at(-1)?.name.endsWith("-dos.dat")');
    const dosData=(await saves()).at(-1).text;
    assert.match(dosData,/\/fixture\/DOSCAR\tfixture\/DOSCAR Si · d ↑\tup/);
    assert.match(dosData,/\/fixture\/scf\/DOSCAR\tscf\/DOSCAR O · p ↓\tdown/);
    assert.match(dosData,/\tatom\t2\t态 \/ eV \/ 原子\t/);
    assert.equal(await cdp.eval('document.querySelector(".electronic-plot .electronic-preview").draggable'),false);
    await cdp.eval('document.querySelector(".electronic-plot").scrollIntoView({block:"center"})');
    // Measure each gesture after painting. The first pick expands the sample
    // details and the plotted image may finish sizing during the scroll.
    const electronicPoints=async()=>{
        const box=await cdp.eval(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
            const r=document.querySelector(".electronic-overlay").getBoundingClientRect();
            resolve({left:r.left,top:r.top,width:r.width,height:r.height});
        })))`);
        const ratio=1100/1050,inset=95*ratio,usable=700-inset-88*ratio;
        return {x:box.left+(103*ratio+2)*box.width/1100,
            y:energy=>box.top+(inset+usable*(3.05-energy)/8)*box.height/700};
    };
    const {x,y}=await electronicPoints();
    const mouse=(type,x,y,extra={})=>cdp.send('Input.dispatchMouseEvent',{type,x,y,...extra});
    await mouse('mouseMoved',x,y(-2.95));
    await wait('crosshair reads one common energy in both plots','document.querySelector(".electronic-crosshair").getAttribute("visibility")==="visible" && document.querySelector(".electronic-hover").textContent.includes("Si · d") && document.querySelector(".electronic-hover").textContent.includes("O · p")');
    await mouse('mousePressed',x,y(-2.95),{button:'left',buttons:1,clickCount:1});
    await mouse('mouseReleased',x,y(-2.95),{button:'left',clickCount:1});
    await wait('band click reports raw k point and projection values','document.querySelector(".electronic-sample").textContent.includes("第 1 个 k 点") && document.querySelector(".electronic-sample").textContent.includes("投影权重")');
    const brush=await electronicPoints();
    await mouse('mousePressed',brush.x+40,brush.y(1),{button:'left',buttons:1,clickCount:1});
    await mouse('mouseMoved',brush.x+40,brush.y(-3.2),{button:'left',buttons:1});
    await mouse('mouseReleased',brush.x+40,brush.y(-3.2),{button:'left',clickCount:1});
    await wait('energy brush commits both bounds',`Math.abs(${efield('起始能量 (eV)')}.valueAsNumber+3.2)<.08 &&
        Math.abs(${efield('结束能量 (eV)')}.valueAsNumber-1)<.08`);
    await cdp.eval('document.querySelector(".electronic .rdt-figure-export").open=true;document.querySelector(".electronic .rdt-figure-export select").value="svg"');
    await ebutton('保存图表');
    await wait('combined vector SVG saved','window.fixture.saves.at(-1)?.name.endsWith("-electronic-joint.svg")');
    assert.match((await saves()).at(-1).text,/\/fixture\/scf\/OUTCAR/);
    assert.match((await saves()).at(-1).text,/#c45362/);

    const bandEdge='document.querySelector(".electronic-edge-table")';
    assert.match(await cdp.eval(bandEdge+'.innerText'),/采样带隙（直接）/);
    await cdp.eval(bandEdge+'.querySelector("tbody button").click()');
    await wait('band edge links to exact plotted sample','document.querySelector(".electronic-sample").textContent.includes("第 6 个 k 点")');
    const projectionChunks=()=>f.calls.filter(c=>c.action==='structureChunk' && c.args.path==='/fixture/PROCAR').length;
    const firstReads=projectionChunks();
    await eset('原子编号','1');
    await wait('changed projection uses the local index','document.querySelector(".electronic").innerText.includes("已从本地投影索引读取")');
    assert.equal(projectionChunks(),firstReads);
    await eset('原子编号','2');
    await wait('repeated projection hits the selection cache','document.querySelector(".electronic").innerText.includes("命中所选投影缓存")');
    assert.equal(projectionChunks(),firstReads);
    f.files.set('/fixture/PROCAR',f.files.get('/fixture/PROCAR')+'\n');
    await ebutton('读取 PROCAR 投影');
    await wait('changed remote projection invalidates both cache layers','document.querySelector(".electronic").innerText.includes("已核对 k 点与能带能量并建立索引") && !document.querySelector(".electronic button.primary").disabled');
    assert.ok(projectionChunks()>firstReads);

    await eset('能量参考','case');
    await wait('case-specific alignments are visible','!document.querySelector(".electronic-case-alignment").hidden');
    const caseSet=(index,label,value)=>cdp.eval('(()=>{const row=document.querySelectorAll(".electronic-case-reference")['+index+']; const node=[...row.querySelectorAll("label")].find(x=>x.firstElementChild.textContent==='+q(label)+').control;node.value='+q(value)+';node.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await caseSet(0,'对齐基准','vbm');
    await ebutton('读取各算例参考');
    await wait('VBM and grid-derived Fermi align independently','document.querySelector(".electronic-case-alignment").innerText.includes("E₀ = -1.6 eV · /fixture/EIGENVAL") && document.querySelector(".electronic-case-alignment").innerText.includes("E₀ = 0.8 eV · /fixture/scf/DOSCAR")');
    await ebutton('重置能量范围');
    await ebutton('导出 DOS DAT');
    await wait('case-specific DOS exports preserve distinct offsets','window.fixture.saves.at(-1)?.text.includes("# alignment=各算例独立零点")');
    const independentlyAligned=(await saves()).at(-1).text;
    assert.match(independentlyAligned,/\t-1\.6\t\/fixture\/EIGENVAL · 所绘 k 路径\tvbm/);
    assert.match(independentlyAligned,/\t0\.8\t\/fixture\/scf\/DOSCAR\tfermi/);
    await clickText('.electronic summary','导出 Origin 多列 DAT');
    await ebutton('保存 Origin DAT');
    await wait('Origin native table has one energy column and both DOS columns','window.fixture.saves.at(-1)?.name.endsWith("-dos-origin.dat")');
    const nativeOrigin=(await saves()).at(-1).text;
    assert.match(nativeOrigin,/^energy_eV\t.+Si · d ↑.+\t.+O · p ↓/m);
    assert.match(nativeOrigin,/^-4\.8\t\t/m);
    await eset('能量网格','first');
    await ebutton('保存 Origin DAT');
    await wait('interpolated Origin table is explicitly identified','window.fixture.saves.at(-1)?.text.includes("table_grid=first_series_linear")');
    await clickText('.electronic summary','电子分析会话');
    await ebutton('保存电子分析会话');
    await wait('session is stored','document.querySelector(".vout-status").textContent.includes("已保存电子分析会话")');
    await ebutton('关闭电子结构');
    await wait('case reopens before saved session recovery','!!document.querySelector(".rdt-case")');
    await clickText('.rdt-case button','能带与态密度');
    await wait('reopening restores reference, multiple curves and projection','document.querySelector(".electronic .vout-status")?.textContent==="PROCAR 投影已读取。" && document.querySelector(".electronic-case-alignment").innerText.includes("E₀ = -1.6 eV") && document.querySelector(".electronic-summary").textContent.includes("2 条 DOS 曲线")');
    assert.equal(await cdp.eval(efield('能量网格')+'.value'),'first');
    assert.match(await cdp.eval('document.querySelector(".electronic-dos-list").innerText'),/Si d/);
    await clickText('.electronic summary','DOS 区间积分');
    await wait('numeric DOS integrals are visible','document.querySelector(".electronic-integrals table")?.innerText.includes("态 / 原子")');
    for (const [name,lo,hi] of [[lowWindow,'-3','-1'],[highWindow,'0','3']]) {
        await eset('积分区间名称',name);await eset('积分起点 (eV)',lo);await eset('积分终点 (eV)',hi);
        await ebutton('保存积分区间');
    }
    await eset('起始能量 (eV)','-0.25');await eset('结束能量 (eV)','0.25');
    await wait('pinned DOS regions survive an unrelated visible energy range',
            'document.querySelector(".electronic-integrals table")?.innerText.includes('+q(lowWindow)+') && document.querySelector(".electronic-integrals table").innerText.includes('+q(highWindow)+')');
    await screenshot("37-dos-integrals", ".electronic-integrals", true);
    await ebutton('导出 DOS 积分 DAT');
    await wait('integral DAT preserves original and normalized integrals','window.fixture.saves.at(-1)?.name.endsWith("-dos-integral.dat")');
    const integralData=(await saves()).at(-1).text;
    assert.match(integralData,/integral_raw\tintegral_normalized/);
    assert.match(integralData,new RegExp('\\t-3\\t-1\\t.+\\t'+lowWindow+'$','m'));
    assert.match(integralData,new RegExp('\\t0\\t3\\t.+\\t'+highWindow+'$','m'));
    await ebutton('重置能量范围');

    await clickText('.electronic summary','能带对比');
    await eset('能量参考','raw');
    const fileReads=path=>f.calls.filter(row=>row.action==='structureChunk' && row.args.path===path).length;
    const baseBefore=fileReads('/fixture/EIGENVAL'),dosBefore=fileReads('/fixture/DOSCAR');
    await eset('对比能带文件','/fixture/EIGENVAL.peer');
    await ebutton('读取数据');
    await wait('matched segment endpoints allow band overlay','document.querySelector(".electronic-band-compare img")?.naturalWidth>0 && document.querySelector(".electronic-band-compare").innerText.includes("已核对两组 k 路径")');
    assert.equal(fileReads('/fixture/EIGENVAL'),baseBefore);
    assert.equal(fileReads('/fixture/DOSCAR'),dosBefore);
    assert.equal(fileReads('/fixture/EIGENVAL.peer'),1);
    const bandDifference='document.querySelector(".electronic-band-difference")';
    assert.match(await cdp.eval(bandDifference+'.innerText'),/待核对共同能量基准/);
    await eset('能量参考','manual');
    await eset('参考能量 (eV)','0.5');
    await wait('band-edge deltas are enabled after a declared common reference',bandDifference+'.innerText.includes("导带底 ΔCBM") && !'+bandDifference+'.innerText.includes("待核对共同能量基准")');
    await cdp.eval(bandDifference+'.querySelector("tbody button").click()');
    await wait('comparison locates the exact k points from both sources',bandDifference+'.innerText.includes("主 k6") && '+bandDifference+'.innerText.includes("对比 k6")');
    await cdp.eval('(()=>{const drawer=document.querySelector(".electronic-band-compare .rdt-figure-export");drawer.open=true;drawer.querySelector("select").value="svg";})()');
    await click('.electronic-band-compare .rdt-figure-export button');
    await wait('exported band comparison contains both marked pairs','window.fixture.saves.at(-1)?.name.endsWith("-bands-compare.svg")');
    await screenshot("38-band-comparison", null, true);
    assert.equal(((await saves()).at(-1).text.match(/data-band-pick/g)||[]).length,4);
    const oldBandImage=await cdp.eval('document.querySelector(".electronic-band-compare img").src');
    await eset('对比能带文件','/fixture/EIGENVAL.broken');
    await ebutton('读取数据');
    await wait('bad added band preserves the prior chart','document.querySelector(".electronic .vout-status").textContent.includes("保留上次成功读取的图。")');
    assert.equal(await cdp.eval('document.querySelector(".electronic-band-compare img").src'),oldBandImage);
    await eset('对比能带文件','/fixture/EIGENVAL.peer');
    f.deferRead('/fixture/EIGENVAL.peer');
    try {
        await ebutton('读取数据');
        await wait('read can be cancelled while the peer file stat is pending','[...document.querySelectorAll(".electronic button")].some(b=>b.textContent==="取消读取" && !b.hidden)');
        await ebutton('取消读取');
        await wait('cancel preserves the previously rendered comparison','document.querySelector(".electronic .vout-status").textContent.includes("已取消读取。保留上次成功读取的图。")');
        assert.equal(await cdp.eval('document.querySelector(".electronic-band-compare img").src'),oldBandImage);
    } finally {f.releaseRead();}
    await eset('对比布局','split');
    await wait('explicit split shares energy range','document.querySelector(".electronic-band-compare").innerText.includes("共享能量范围")');
    await ebutton('导出能带对比 DAT');
    await wait('two sampled EIGENVAL sources written to one DAT','window.fixture.saves.at(-1)?.name.endsWith("-bands-compare.dat")');
    assert.match((await saves()).at(-1).text,/^\/fixture\/EIGENVAL\.peer\t/m);

    await clickText('.electronic summary','平面平均势与功函数');
    await eset('LOCPOT 文件','/fixture/scf/LOCPOT');
    await ebutton('读取 LOCPOT');
    const vacuumPanel='document.querySelector(".electronic-vacuum")';
    await wait('two independent work functions derived from the slab',vacuumPanel+'.innerText.includes("5.25") && '+vacuumPanel+'.innerText.includes("3.9")');
    assert.match(await cdp.eval(vacuumPanel+'.innerText'),/4\.3/);
    await screenshot("39-work-function", null, true);
    await ebutton('导出真空势 DAT');
    await wait('planar potentials physically exported','window.fixture.saves.at(-1)?.name.endsWith("-vacuum-potential.dat")');
    assert.match((await saves()).at(-1).text,/vacuum_minus_eV=4.85/);
    const chart='.electronic-vacuum-chart';
    // Changing the capture language or viewport can reflow the panels above the chart.
    await cdp.eval(`(async()=>{
        const node=document.querySelector(${q(chart)});
        await node.querySelector('img').decode();
        await document.fonts.ready;
        node.scrollIntoView({block:'center',behavior:'instant'});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    })()`);
    const vacuumBox=await until('vacuum chart is ready for pointer input',()=>cdp.eval(`(() => {
        const svg=document.querySelector(${q(chart+' svg')});
        const r=svg.getBoundingClientRect();
        return r.width>0 && r.height>0 && [.75,.92].every(x=>svg.parentElement.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height*.42))) &&
            {left:r.left,top:r.top,width:r.width,height:r.height};
    })()`));
    const targetX=x=>vacuumBox.left+(93+(926-93)*x/19.75)*vacuumBox.width/950;
    const targetY=vacuumBox.top+vacuumBox.height*.42;
    await mouse('mousePressed',targetX(15),targetY,{button:'left',buttons:1,clickCount:1});
    await mouse('mouseMoved',targetX(18.5),targetY,{button:'left',buttons:1});
    await wait('live vacuum brush computes the plateau slope',vacuumPanel+'.innerText.includes("斜率")');
    await mouse('mouseReleased',targetX(18.5),targetY,{button:'left',clickCount:1});
    await wait('pointer drag commits a manual plateau on the correct side',vacuumPanel+'.querySelector("tbody").innerText.includes("+ 法向 · 手动")');
    await eset('手动选区的表面','minus');
    await eset('选区起点 (Å)','1');
    await eset('选区终点 (Å)','5');
    await ebutton('应用手动选区');
    await wait('manual bounds use both independent sides',vacuumPanel+'.querySelector("tbody").innerText.includes("− 法向 · 手动")');
    await ebutton('导出真空势 DAT');
    await wait('export records manual intervals and diagnostics','window.fixture.saves.at(-1)?.text.includes("mode=manual; selected_A=1,5")');
    assert.match((await saves()).at(-1).text,/slope_eV_A=0/);
    const vacuumReadCount=fileReads('/fixture/scf/LOCPOT');
    await ebutton('读取 LOCPOT');
    await wait('LOCPOT snapshot reload completes','document.querySelector(".electronic .vout-status").textContent==="平面平均势已读取。"');
    assert.equal(fileReads('/fixture/scf/LOCPOT'),vacuumReadCount);
    await cdp.eval(vacuumPanel+'.querySelector("tbody button").click()');
    await wait('selected plateau becomes a DOS source zero','document.querySelector(".electronic-case-alignment").innerText.includes("E₀ = 5.25 eV · /fixture/scf/LOCPOT")');
    await ebutton('导出 DOS DAT');
    await wait('applied vacuum zero is retained in DOS data','window.fixture.saves.at(-1)?.text.includes("各算例真空能级")');
    assert.match((await saves()).at(-1).text,/\t5\.25[0-9]*\t\/fixture\/scf\/LOCPOT · c \+ 法向 · .+ Å\tvacuum/);
    await ebutton('读取各算例参考');
    // The path-only EIGENVAL.peer has no grid Fermi source. Its missing reference
    // must stay excluded without invalidating the two independent, usable zeros.
    const referenceHealth='就绪 2 · 旧值 0（已确认 0）· 缺失 1 · 未使用 1';
    await wait('manual zero checked; peer without a grid reference excluded',
        'document.querySelector(".electronic .vout-status").textContent==='+q(referenceHealth));
    const checkedReferences=await cdp.eval(`(() => {
        const panel=document.querySelector('.electronic-case-alignment');
        const rows=[...panel.querySelectorAll('.electronic-case-reference')];
        const status=path=>rows.find(row=>row.querySelector('strong').title.split('\\n').includes(path))
            ?.querySelector('.vout-caption').innerText;
        return {health:panel.querySelector('.electronic-reference-health').innerText,
            band:status('/fixture/EIGENVAL'),peer:status('/fixture/EIGENVAL.peer'),scf:status('/fixture/scf/DOSCAR')};
    })()`);
    assert.equal(checkedReferences.health,referenceHealth);
    assert.match(checkedReferences.band,/^E₀ = -1\.6 eV · \/fixture\/EIGENVAL · /);
    assert.equal(checkedReferences.peer,'请指定此算例的 k 点网格计算输出。');
    assert.match(checkedReferences.scf,/^E₀ = 5\.25 eV · \/fixture\/scf\/LOCPOT · c \+ 法向 · .+ 至 .+ Å/);
    assert.equal(fileReads('/fixture/scf/LOCPOT'),vacuumReadCount);
    await clickText('.electronic summary','电子分析会话');
    await ebutton('保存电子分析会话');
    await ebutton('关闭电子结构');
    await wait('case page before reopening manual selections','!!document.querySelector(".rdt-case")');
    await clickText('.rdt-case button','能带与态密度');
    await wait('manual LOCPOT selections restore with their saved session',
        'document.querySelector(".electronic-vacuum table")?.innerText.includes("− 法向 · 手动")');
    await clickText('.electronic summary','DOS 区间积分');
    await wait('named DOS regions restore after reopening','document.querySelector(".electronic-integral-ranges").innerText.includes('+q(lowWindow)+')');
    await screenshot('06-electronic');
    await ebutton('关闭电子结构');
    await wait('electronic analysis returns to original case','!!document.querySelector(".rdt-case")');
    console.log('PASS: separate case references, linked band edges, PROCAR cache and invalidation, restored analysis session, Origin DAT, and vector SVG exports');

    await cdp.eval('openVaspOutput('+q(sid)+','+q(root+'/OUTCAR.scan')+')');
    await wait('convergence baseline opens from the native OUTCAR reader','document.querySelector(".vout-status")?.textContent.includes("已读取 1 步")');
    await vbutton('多算例对比');
    const pane='.vout-compare';
    await clickText(pane+' summary','手动输入路径');
    await cdp.eval('document.querySelector(".vout-compare textarea").value="/fixture/scf/OUTCAR.scan"');
    await vbutton('读取对比算例');
    await wait('static convergence peer loaded','document.querySelector(".vout-compare .vout-compare-segments").children.length===2');
    await vset('比较模式','convergence');
    await wait('ENCUT convergence calculation renders two complete static steps','document.querySelector(".vout-compare-summary").innerText.includes("k 网格同时改变") && document.querySelector(".vout-compare-summary").innerText.includes("30")');
    await screenshot("40-convergence", ".vout-compare-summary", true);
    await vset('参数扫描目录','/fixture');
    await vbutton('扫描目录并读取算例');
    await wait('folder scan detects both changing convergence parameters',
        'document.querySelector(".vout-compare").innerText.includes("ENCUT 和 k 网格都在变化")');
    await vset('收敛阈值 (meV/原子)','31');
    await wait('threshold and mixed parameter flags are independent',
        'document.querySelector(".vout-compare-summary").innerText.includes("阈值内") && document.querySelector(".vout-compare-summary").innerText.includes("多参数同时变化")');
    await vset('扫描参数','mesh');
    await wait('k-point density comparison uses full mesh sizes','document.querySelector(".vout-compare-summary").innerText.includes("6×6×1") && document.querySelector(".vout-compare-summary").innerText.includes("ENCUT 不同")');
    await vbutton('导出收敛 DAT');
    await wait('convergence DAT saved','window.fixture.saves.at(-1)?.name.endsWith("-vasp-convergence.dat")');
    assert.match((await saves()).at(-1).text,/reference=\/fixture\/OUTCAR\.scan; axis=mesh/);
    assert.match((await saves()).at(-1).text,/4×4×1 Γ\t16\t30/);
    assert.match((await saves()).at(-1).text,/threshold=31 meV\/原子/);
    await vbutton('关闭算例对比');
    await vbutton('关闭分析');
    console.log('PASS: matched band overlay and split layouts, DOS interval integral, LOCPOT work functions and vacuum origin, static ENCUT/k-mesh convergence');

    f.files.set(noCellPath,noCell);
    await cdp.eval('openStructure('+q(sid)+','+q(noCellPath)+',"xyz")');
    await wait('XYZ without a cell exposes the direct editor',
        '[...document.querySelectorAll(".swb button")].some(b=>b.textContent==="添加晶胞" && !b.hidden)');
    await button('添加晶胞');
    for (const [label,value] of [['a X',4],['b X',1],['b Y',4],['c Z',5]]) await set(label,value);
    for (const label of ['a 边界','b 边界','c 边界']) await set(label,'yes');
    const initialImage=await canvasImage();
    await button('预览晶胞修改');
    assert.notEqual(await canvasImage(),initialImage);
    await button('应用修改');
    await wait('validated lattice is immediately used by the workbench','document.querySelector(".swb-view-info button[hidden]") && document.querySelector(".swb-status").textContent.includes("晶胞已应用")');
    const withCell=await canvasImage();
    assert.notEqual(withCell,initialImage);
    await button('撤销');
    await wait('undo restores the missing-cell action','[...document.querySelectorAll(".swb button")].some(b=>b.textContent==="添加晶胞" && !b.hidden)');
    await button('重做');
    assert.equal(f.files.get(noCellPath),noCell);
    await tab('导出');
    assert.equal(await cdp.eval(field('格式')+'.value'),'extxyz');
    const cellSaveCount=(await saves()).length;
    await button('导出');
    await wait('the workbench writes ExtXYZ with its applied matrix','window.fixture.saves.length==='+String(cellSaveCount+1));
    const exportedCell=(await saves()).at(-1);
    assert.match(exportedCell.text,/Lattice="\+?4\.0+ 0\.0+ 0\.0+ \+?1\.0+ \+?4\.0+ 0\.0+ 0\.0+ 0\.0+ \+?5\.0+"/);
    assert.match(exportedCell.text,/forces:R:3:magmom:R:1/);
    for (const format of ['cif','lammps-data','pdb']) {
        await set('格式',format);await button('导出');
        await wait('format review lists geometry, masks and properties','document.querySelector(".swb-export-fields").textContent.includes("原子属性") && !document.querySelector(".swb-review").hidden');
        const saved=(await saves()).length;
        await screenshot("41-format-review", ".swb-export-fields", true);
        await button('接受警告并导出');
        await wait('local file was generated for '+format,'window.fixture.saves.length==='+String(saved+1));
    }
    const pdb=(await saves()).at(-1).text;
    assert.match(pdb,/^CRYST1/m);
    f.files.set(pdbRoundtrip,pdb);
    await openAtomCriteria();
    await set('原子属性','force');
    await button('计算原子属性');
    await wait('atom forces show in the color legend','document.querySelector(".swb-particle-key").textContent.includes("eV/Å")');
    await set('原子属性','moment');await set('取值分量','x');
    await button('计算原子属性');
    await wait('signed magnetic moments show in the color legend','document.querySelector(".swb-particle-key").textContent.includes("-2") && document.querySelector(".swb-particle-key").textContent.includes("μB")');
    await set('原子属性','none');
    await set('选择元素','O');await button('应用原子选择条件');
    await tab('显示');await click('[data-work-tool=atom-colors]');
    await set('自定义原子颜色','#287dc4');await button('应用到选中原子');
    await tab('编辑');await chooseAtom();
    await tab('显示');await click('[data-work-tool=atom-colors]');
    await set('自定义原子颜色','#ff6432');await button('应用到选中原子');
    await wait('picked atom reports its independent color','document.querySelector(".swb-selection-pick").textContent.includes("#ff6432")');
    await tab('显示');
    assert.ok(await cdp.eval(`![...document.querySelectorAll('.swb-display-controls button')].some(b=>b.textContent==='晶胞外原子和键')`));
    await clickText('.swb summary','周期镜像与超胞');
    assert.ok(await cdp.eval(`(() => {const row=document.querySelector('.swb-periodic .swb-outside-actions');return row.getBoundingClientRect().width>0 && [...row.querySelectorAll('button')].every(b=>b.disabled);})()`));
    await button('显示周围一圈');
    assert.match(await cdp.eval('document.querySelector(".swb-periodic").innerText'),/额外显示 26 个晶胞/);
    assert.equal(await cdp.eval(field('回卷到原胞（仅显示）')+'.checked'),false);
    await tab('编辑');await set('原子序号（从 1 开始）',2);await button('选择');
    await wait('outside atoms have direct retain and hide controls',
        '[...document.querySelectorAll(".swb button")].some(b=>b.textContent==="保留选中的晶胞外对象" && !b.disabled && !b.closest("[hidden]"))');
    await screenshot("42-periodic-objects", null, true);
    const beforeHide=await canvasImage();
    assert.ok(await cdp.eval('document.querySelector(".swb-selection-status").innerText.includes("ID 2")'));
    await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
    assert.notEqual(await canvasImage(),beforeHide);
    await atomTableTab();
    assert.ok(await cdp.eval('document.querySelector(\'.swb-atom-table tr[data-hidden="true"] button[aria-label="还原原子 ID 2"]\')'));
    await click('.swb-atom-table button[aria-label="还原原子 ID 2"]');
    await tab('编辑');await set('原子序号（从 1 开始）',2);await button('选择');
    await tab('显示');await button('保留选中的晶胞外对象');
    await set('晶胞外对象','kept');
    const keepImage=await canvasImage();
    await clickText('.swb summary','材质与光照');
    await set('环境补光 (%)',55);await set('原子不透明度 (%)',45);
    assert.notEqual(await canvasImage(),keepImage);
    await tab('导出');
    const imageCount=await cdp.eval('window.fixture.images.length');
    await button('保存图片');
    await wait('final visibility and transparent rendering use the normal image export path','window.fixture.images.length==='+String(imageCount+1));
    await set('格式','pdb'); await set('保存位置','remote'); await set('小数位数',3);
    await set('图片格式','tiff'); await set('图片分辨率',3);
    await cdp.eval(field('透明背景')+'.click()');
    await set('全部原子大小 (%)',175);
    await tab('编辑'); await chooseAtom();
    await cdp.eval('document.querySelector(".swb-view > canvas").focus()');
    await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    await wait('Delete hides the selected ordinary atom in the status bar','[...document.querySelectorAll(".swb-selection-status button")].some(b=>b.textContent==="恢复隐藏对象" && !b.hidden)');
    await button('恢复隐藏对象');
    await chooseAtom(); await clickText('.swb summary','原子约束');await clickText('.swb summary','单原子约束');await button('固定原子');
    assert.ok(await cdp.eval('[...document.querySelectorAll(".swb-atom-constraints input")].every(x=>!x.checked)'));
    await button('保存会话');
    await button('会话管理'); await set('会话名称',figureView); await button('保存命名会话');
    await set('已保存会话','quick');
    await screenshot("43-session-manager", null, true);
    const deleteQuick = async accept => {
        const previous = cdp.dialogs.length;
        const clicked = button('删除会话');
        await until('quick delete asks for confirmation',()=>cdp.dialogs.length>previous);
        assert.match(cdp.dialogs.at(-1).message,/删除上次快速保存/);
        await cdp.send('Page.handleJavaScriptDialog',{accept});
        await clicked;
    };
    await deleteQuick(false);
    assert.equal(await cdp.eval(field('已保存会话')+'.value'),'quick');
    await deleteQuick(true);
    await wait('quick session removed and named session retained',`${field('已保存会话')}.options.length===1 && ${field('已保存会话')}.selectedOptions[0].text===${q(figureView)}`);
    await wait('draft recovery point is still available','[...document.querySelectorAll(".swb-session-dialog button")].some(b=>b.textContent==="恢复编辑副本" && !b.disabled)');
    await button('关闭会话管理');
    assert.equal(await cdp.eval(field('全部原子大小 (%)')+'.valueAsNumber'),100);
    for (const [label,value] of [['格式','extxyz'],['保存位置','local'],['小数位数','10'],['图片格式','png'],['图片分辨率','2'],['晶胞外对象','normal'],['a 轴终点','1']])
        assert.equal(await cdp.eval(field(label)+'.value'),value);
    assert.equal(await cdp.eval(field('透明背景')+'.checked'),false);
    await wait('quick deletion restores the original source with no cell','!document.querySelector(".swb-view-info button").hidden');
    await chooseAtom();
    assert.ok(await cdp.eval('[...document.querySelectorAll(".swb-atom-constraints input")].every(x=>x.checked)'), 'quick deletion restores original unconstrained atom');
    assert.equal(await cdp.eval('document.querySelector(".swb-outside-list").children.length'),0);
    const resetCanvas=await canvasImage();
    await set('键不透明度 (%)',0);
    assert.notEqual(await canvasImage(),resetCanvas,'bond controls still update the reset appearance');
    await set('键不透明度 (%)',100);
    await button('关闭工作台');
    await cdp.eval('openStructure('+q(sid)+','+q(noCellPath)+',"xyz")');
    await wait('reopening after deletion shows source and defaults','document.querySelector(".swb-path")?.textContent.endsWith("/properties.xyz") && document.querySelector(".swb-frame-label").textContent.includes("3 个原子")');
    assert.equal(await cdp.eval(field('全部原子大小 (%)')+'.valueAsNumber'),100);
    await button('会话管理');
    assert.equal(await cdp.eval(field('已保存会话')+'.options.length'),1);
    await button('恢复默认视图和导出设置');
    await wait('reset works with no quick session','document.querySelector(".swb-session-dialog .swb-measure").textContent.includes("已恢复视图和导出默认设置")');
    await button('关闭会话管理'); await button('关闭工作台');
    console.log('PASS: quick session deletion, default viewing and export settings, named session and draft recovery retained');
    await cdp.eval('openStructure('+q(sid)+','+q(pdbRoundtrip)+',"pdb")');
    await wait('native workbench can reopen exported PDB','document.querySelector(".swb-path")?.textContent.endsWith("/roundtrip.pdb") && document.querySelector(".swb-frame-label").textContent.includes("3 个原子")');
    await button('关闭工作台');
    console.log('PASS: XYZ cell edit and immutable input, format review and PDB round-trip, atom color overrides and measured properties, live outside visibility and image export');

    f.files.set(recoveryOrdinalPath,xdatcar);
    await cdp.eval('openStructure('+q(sid)+','+q(recoveryOrdinalPath)+',"xdatcar")');
    await frame(1,4);
    await button('下一帧'); await frame(2,17);
    await button('复制当前帧');
    await chooseAtom();
    await set('X',4.25); await button('预览原子修改'); await button('应用修改');
    await button('保存会话');
    await button('返回轨迹'); await button('下一帧'); await frame(3,29);
    await button('查看编辑副本'); await frame(2,17);
    await button('会话管理');
    await deleteQuick(true);
    await button('关闭会话管理');
    assert.match(await cdp.eval('document.querySelector(".swb-frame-label").textContent'),/^第 2 \/ 3 帧 · 原始步号 17/);
    await chooseAtom();
    assert.deepEqual(await xyz(),[3,4,2],'clearing the quick view restores the source of the displayed edited frame');
    await button('关闭工作台');

    const pickInput='2\nLattice="8 0 0 0 8 0 0 0 8" pbc="T F F" Properties=species:S:1:pos:R:3\nSi 7.1 4 4\nO 8.7 4 4\n';
    f.files.set(pickPath,pickInput);
    await cdp.eval('openStructure('+q(sid)+','+q(pickPath)+',"extxyz")');
    await wait('dedicated bond fixture rendered','document.querySelector(".swb-path")?.textContent.endsWith("/pick-regression.extxyz") && document.querySelector(".swb-frame-label").textContent.includes("2 个原子")');
    await clickText('.swb summary','周期镜像与超胞');
    await cdp.eval('(()=>{const wrap='+field('回卷到原胞（仅显示）')+';if (wrap.checked) wrap.click();})()');
    await clickText('.swb summary','晶胞线框');
    await cdp.eval('(()=>{const cell='+field('显示晶胞')+';if (cell.checked) cell.click();})()');
    await set('投影','orthographic'); await set('从哪边看','2');await cdp.eval('document.querySelector("[data-apply-view]").click()'); await button('适应窗口');
    await clickText('.swb summary','材质与光照');
    await set('结构背景','black'); await set('表面材质','flat'); await set('原子不透明度 (%)',0);
    await cdp.eval('(()=>{const shadow='+field('投影阴影')+';if (shadow.checked) shadow.click();})()');
    await clickText('.swb summary','成键与键长'); await clickText('.swb summary','键外观');
    await set('键着色','uniform'); await set('键颜色','#ed24a1'); await set('键宽度 (%)',165);
    await set('键不透明度 (%)',100); await set('键样式','dash');
    const readBondPositions=()=>cdp.eval(`(() => {
        const canvas=document.querySelector('.swb-view > canvas'),rect=canvas.getBoundingClientRect(),y=Math.floor(canvas.height/2);
        const row=canvas.getContext('2d').getImageData(0,y,canvas.width,1).data;
        const lit=[];
        for (let i=0;i<canvas.width;i++) if (row[i*4]>210 && row[i*4+1]<65 && row[i*4+2]>130) lit.push(i);
        const gaps=lit.flatMap((x,index)=>index>0 && x-lit[index-1]>=7 ? [(x+lit[index-1])/2] : []);
        if (!gaps.length) throw Error('A visible dashed gap is required');
        const x=p=>rect.left+p*rect.width/canvas.width;
        return {on:x(lit[Math.floor(lit.length*.75)]),off:[x(gaps[0]),x(gaps.at(-1))],y:rect.top+(y+.5)*rect.height/canvas.height};
    })()`);
    const selectedOutsideBond='document.querySelector(".swb-outside-actions [role=status]").textContent.includes("晶胞外键")';
    const checkDashedPicking=async()=>{
        await canvasImage();
        const {on,off,y}=await readBondPositions();
        const pickAt=async x=>{
            await mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
            await mouse('mouseReleased',x,y,{button:'left',clickCount:1});
        };
        for (const x of off) {
            await pickAt(x);
            assert.equal(await cdp.eval(selectedOutsideBond),false,'a dashed gap is not a selectable bond');
        }
        await button('框选');
        const boxAt=async x=>{
            await mouse('mousePressed',x-1,y-5,{button:'left',buttons:1,clickCount:1});
            await mouse('mouseMoved',x+1,y+5,{button:'left',buttons:1});
            await mouse('mouseReleased',x+1,y+5,{button:'left',clickCount:1});
        };
        await boxAt(off[0]);
        assert.equal(await cdp.eval(selectedOutsideBond),false,'box selection excludes an unpainted gap');
        await boxAt(on);
        assert.equal(await cdp.eval(selectedOutsideBond),true,'box selection finds the painted dash');
        await button('点选');
        await pickAt(on);
        assert.equal(await cdp.eval(selectedOutsideBond),true,'the painted dash can be picked');
    };
    await checkDashedPicking();
    await set('统一成键截断',.25); await button('应用统一截断');
    assert.equal(await cdp.eval(selectedOutsideBond),false,'changing the cutoff clears the removed outside bond selection');
    await cdp.eval('document.querySelector(".swb-view > canvas").focus()');
    await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    assert.equal(await cdp.eval('document.querySelector(".swb-outside-list").children.length'),0,'Delete does not act on a stale bond');
    await button('恢复自动成键');
    await cdp.eval(`window.fixture.originalPutImageData=CanvasRenderingContext2D.prototype.putImageData;
        CanvasRenderingContext2D.prototype.putImageData=function(){throw Error('Use viewport fallback for this test');};true`);
    try {
        await set('键宽度 (%)',175);
        await checkDashedPicking();
    } finally {
        await cdp.eval('CanvasRenderingContext2D.prototype.putImageData=window.fixture.originalPutImageData; delete window.fixture.originalPutImageData');
    }
    await set('显示模式','atoms'); await set('原子不透明度 (%)',100);
    const pickMirrorAt=async (position,additive=false)=>{
        await button('保存会话');
        const point=await cdp.eval(`(() => {
            const key='rdt.structure.session.v1:'+JSON.stringify([${q(sid)},${q(pickPath)}]);
            const camera=JSON.parse(localStorage.getItem(key)).camera;
            const rect=document.querySelector('.swb-view > canvas').getBoundingClientRect();
            const scale=Math.min(rect.width,rect.height)*.36*camera.zoom;
            return {x:rect.left+rect.width/2+scale*(${position}-camera.center[0])/camera.extent,y:rect.top+rect.height/2};
        })()`);
        const modifiers=additive ? 8 : 0;
        await mouse('mousePressed',point.x,point.y,{button:'left',buttons:1,clickCount:1,modifiers});
        await mouse('mouseReleased',point.x,point.y,{button:'left',clickCount:1,modifiers});
    };
    const pickMirror=async()=>{
        await setImageRadius('a',1);
        await pickMirrorAt(16.7);
        assert.match(await cdp.eval('document.querySelector(".swb-selection-status").innerText'),/ID 2.*\[1, 0, 0\]/);
    };
    const mirrorPickShown='!document.querySelector(".swb-selection-status button[aria-keyshortcuts=Delete]").hidden';
    await pickMirror();
    await setImageRadius('a',0);
    assert.equal(await cdp.eval(mirrorPickShown),false,'selection clears when the picked atom image disappears');
    await cdp.eval('document.querySelector(".swb-view > canvas").focus()');
    await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    assert.equal(await cdp.eval('document.querySelector(".swb-outside-list").children.length'),0);
    await pickMirror();await pickMirrorAt(15.1,true);
    await button('保留选中的晶胞外对象');
    assert.equal(await cdp.eval('document.querySelector(".swb-outside-list").children.length'),2,'retaining a Shift selection stores both mirrors');
    await button('撤销');
    assert.equal(await cdp.eval('document.querySelector(".swb-outside-list").children.length'),0,'undo restores the entire mirror batch');
    await pickMirror();
    await click('[data-work-tool=periodic]');
    await set('晶胞外对象','kept');
    assert.equal(await cdp.eval(mirrorPickShown),false,'selection clears when only retained images are visible');
    await set('晶胞外对象','normal'); await pickMirror(); await button('保留选中的晶胞外对象');
    const keptPixels=()=>cdp.eval(`(() => {
        const canvas=document.querySelector('.swb-view > canvas');
        const {data}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
        let count=0;
        for(let i=0;i<data.length;i+=4) if(data[i]===77 && data[i+1]===230 && data[i+2]===207) count++;
        return count;
    })()`);
    await canvasImage();
    assert.ok(await keptPixels()>0,'retained outside atom is marked while the controls are open');
    await click('[data-work-tool=material]');
    await canvasImage();
    assert.equal(await keptPixels(),0,'the retention marker is removed when the controls close');
    await click('[data-work-tool=periodic]');
    await setImageRadius('a',0);
    await pickMirrorAt(16.7);
    assert.match(await cdp.eval('document.querySelector(".swb-selection-status").innerText'),/ID 2.*\[1, 0, 0\]/);
    await pickMirrorAt(15.1);
    assert.equal(await cdp.eval(mirrorPickShown),false,'a retained out-of-range atom does not bring the rest of its image along');
    await setImageRadius('a',1);
    await pickMirrorAt(15.1);
    assert.match(await cdp.eval('document.querySelector(".swb-selection-status").innerText'),/ID 1.*\[1, 0, 0\]/,'explicitly expanding the range still shows all atoms in that image');
    await button('保存会话'); await button('关闭工作台');
    await cdp.eval('openStructure('+q(sid)+','+q(pickPath)+',"extxyz")');
    await restoreQuick();
    await wait('workbench restores its picked mirror','document.querySelector(".swb-status")?.textContent.includes("已恢复")');
    assert.match(await cdp.eval('document.querySelector(".swb-selection-status").innerText'),/ID 1.*\[1, 0, 0\]/);
    await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
    assert.match(await cdp.eval('document.querySelector(".swb-outside-list").textContent'),/隐藏.*ID 1/);
    await button('撤销');
    assert.doesNotMatch(await cdp.eval('document.querySelector(".swb-outside-list").textContent'),/隐藏.*ID 1/);
    await button('重做');
    assert.match(await cdp.eval('document.querySelector(".swb-outside-list").textContent'),/隐藏.*ID 1/);
    await button('恢复隐藏对象');
    const remainingOutside=await cdp.eval('document.querySelector(".swb-outside-list").textContent');
    assert.match(remainingOutside,/保留.*ID 2/);
    assert.doesNotMatch(remainingOutside,/隐藏/,'global restoration clears periodic hides and retains explicitly kept atoms');
    await button('关闭工作台');
    console.log('PASS: original draft recovery, dashed bond picking, and periodic selection save and global restore');

    f.files.set(overlapPath,'3\nLattice="20 0 0 0 20 0 0 0 20" pbc="F F F" Properties=species:S:1:pos:R:3\nSi 5 8 12\nSi 11 8 12\nO 8 8 1\n');
    await cdp.eval('openStructure('+q(sid)+','+q(overlapPath)+',"extxyz")');
    await wait('overlap fixture rendered','document.querySelector(".swb-path")?.textContent.endsWith("/overlap.extxyz") && document.querySelector(".swb-frame-label").textContent.includes("3 个原子")');
    await clickText('.swb summary','晶胞线框');
    // Browser input, not node.click() or events forced onto the canvas: the
    // focused toolbar button becomes disabled at either end of the history.
    const historyKey=async(key,shift=false)=>{
        for (const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{
            type,key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0),modifiers:shift?10:2});
    };
    const clickHistory=async shortcut=>{
        const {x,y}=await cdp.eval(`(() => {
            const node=document.querySelector('.swb-edit-history button[aria-keyshortcuts~="${shortcut}"]');
            const r=node.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if (node.disabled || !node.contains(document.elementFromPoint(x,y))) throw Error('Unavailable history control: ${shortcut}');
            return {x,y};
        })()`);
        await mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased',x,y,{button:'left',clickCount:1});
        await canvasImage();
    };
    const cellShown=()=>cdp.eval(field('显示晶胞')+'.checked'),initialCellShown=await cellShown();
    await cdp.eval(field('显示晶胞')+'.click()');
    assert.equal(await cellShown(),!initialCellShown);
    await clickHistory('Control+Z');
    assert.equal(await cellShown(),initialCellShown);
    await historyKey('y');
    assert.equal(await cellShown(),!initialCellShown,'Ctrl+Y works immediately after clicking the last Undo');
    await historyKey('z');
    await clickHistory('Control+Y');
    assert.equal(await cellShown(),!initialCellShown);
    await historyKey('z');
    assert.equal(await cellShown(),initialCellShown,'Ctrl+Z works immediately after clicking the last Redo');
    await cdp.eval('(()=>{const cell='+field('显示晶胞')+';if(cell.checked)cell.click();})()');
    await set('从哪边看','2');await cdp.eval('document.querySelector("[data-apply-view]").click()'); await set('投影','orthographic'); await button('适应窗口');
    await clickText('.swb summary','原子外观');
    await set('全部原子大小 (%)',100); await set('元素外观','O'); await set('颜色选择器','#db0029');
    await clickText('.swb summary','材质与光照');
    await set('原子不透明度 (%)',100); await set('表面材质','flat');
    await set('显示模式','ball-stick');
    await clickText('.swb summary','成键与键长'); await clickText('.swb summary','键外观');
    await set('键样式','solid'); await set('键着色','uniform'); await set('键颜色','#05ff31');
    await set('键不透明度 (%)',100); await set('键宽度 (%)',175);
    await set('统一成键截断',6.1); await button('应用统一截断');
    const centerPixel=()=>cdp.eval(`(() => {
        const c=document.querySelector('.swb-view > canvas');
        return Array.from(c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data);
    })()`);
    const pickOverlap=async(fraction=0.5)=>{
        const {x,y}=await cdp.eval(`(() => {const r=document.querySelector('.swb-view > canvas').getBoundingClientRect();return {x:r.left+r.width*${fraction},y:r.top+r.height*${fraction}};})()`);
        await mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased',x,y,{button:'left',clickCount:1});
    };
    const selectionStatus=()=>cdp.eval('document.querySelector(".swb-selection-status").innerText');
    await canvasImage();
    assert.deepEqual(await centerPixel(),[5,255,49,255],'the visible foreground pixel belongs to the bond');
    await set('表面材质','ceramic'); await canvasImage();
    assert.notDeepEqual(await centerPixel(),[5,255,49,255],'shared ceramic material changes the foreground bond');
    await set('表面材质','flat'); await canvasImage();
    await pickOverlap();
    assert.match(await selectionStatus(),/#1 Si – #2 Si/,'a foreground bond beats the atom behind it');
    const oneBond='.swb-appearance .swb-tool-card:has(> .swb-tool-card-body > .swb-surface-controls) .swb-opacity-editor';
    await cdp.eval(`document.querySelector('.swb-appearance').open=true;document.querySelector('${oneBond}').closest('details').open=true;`);
    await wait('selected bond can be styled',`!document.querySelector('${oneBond} button[type=submit]').disabled`);
    await cdp.eval(`document.querySelector('${oneBond} input').value='0'`);
    await clickText(oneBond+' button','应用不透明度');
    await canvasImage();assert.deepEqual(await centerPixel(),[219,0,41,255]);
    assert.equal(await cdp.eval(field('键不透明度 (%)')+'.valueAsNumber'),100);
    await set('表面材质','ceramic'); await canvasImage();
    assert.notDeepEqual(await centerPixel(),[219,0,41,255],'the same ceramic material changes the atom surface');
    await set('表面材质','flat'); await canvasImage();
    await clickText(oneBond+' button','沿用总体设置');
    await mouse('mouseMoved',2,2,{buttons:0}); // Exclude hover from the selection and history checks.
    await canvasImage();
    const pickedBondStatus=await selectionStatus(),selectedBondPixel=[252,226,130,255];
    assert.match(pickedBondStatus,/#1 Si – #2 Si/);
    assert.deepEqual(await centerPixel(),selectedBondPixel,'removing the override restores the selected bond highlight');
    await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
    await canvasImage(); assert.deepEqual(await centerPixel(),[219,0,41,255]);
    await historyKey('z');
    await canvasImage();
    assert.equal(await selectionStatus(),pickedBondStatus,'Ctrl+Z restores the same selected foreground bond');
    assert.deepEqual(await centerPixel(),selectedBondPixel,'the restored selection is highlighted');
    await historyKey('Z',true);
    await canvasImage();
    assert.doesNotMatch(await selectionStatus(),/#1 Si – #2 Si/);
    assert.deepEqual(await centerPixel(),[219,0,41,255],'Ctrl+Shift+Z hides the foreground bond again');

    // The uniform green belongs to the unselected bond, not to the restored selection.
    await historyKey('z');
    await pickOverlap(0.25); // Empty space above and to the left of the Si–Si bond.
    await canvasImage();
    assert.doesNotMatch(await selectionStatus(),/#1 Si – #2 Si/);
    assert.deepEqual(await centerPixel(),[5,255,49,255],'clearing the selection reveals the original bond color');
    await pickOverlap();
    assert.equal(await selectionStatus(),pickedBondStatus,'the restored bond is still pickable');
    await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
    await canvasImage();
    await pickOverlap();
    assert.match(await selectionStatus(),/原子 #3/,'the atom is selectable once the foreground bond is hidden');
    await atomTableTab();
    await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tbody tr").length'),3);
    assert.ok(await cdp.eval('document.querySelector(\'.swb-atom-table tr[data-hidden="true"] button[aria-label="还原原子 ID 3"]\')'));
    await click('.swb-atom-table button[aria-label="还原原子 ID 3"]');
    await canvasImage(); assert.deepEqual(await centerPixel(),[219,0,41,255],'the table restores only the atom');
    await tab('显示'); await set('统一成键截断',6.1); await button('应用统一截断');
    await canvasImage(); assert.deepEqual(await centerPixel(),[5,255,49,255],'reapplying the cutoff restores a visually deleted bond');
    await cdp.eval(`window.fixture.originalPutImageData=CanvasRenderingContext2D.prototype.putImageData;
        CanvasRenderingContext2D.prototype.putImageData=function(){throw Error('Use viewport fallback for this test');};true`);
    try {
        await set('键宽度 (%)',180);
        await canvasImage();
        const [red,green]=await centerPixel();
        assert.ok(green>2*red,'the fallback also paints the front bond across the antialiased join');
        await pickOverlap();
        assert.match(await selectionStatus(),/#1 Si – #2 Si/);
    } finally {
        await cdp.eval('CanvasRenderingContext2D.prototype.putImageData=window.fixture.originalPutImageData; delete window.fixture.originalPutImageData');
    }
    console.log('PASS: pointer targets follow the visible front surface in both rendering paths');

    await atomTableTab();
    const atomChecks=()=>cdp.eval(`Array.from(document.querySelectorAll('.swb-atom-table [data-atom-check]:checked'),node=>Number(node.dataset.atomCheck)).sort()`);
    const elementCheck='[data-element-group="Si"] > summary > input';
    await click('.swb-atom-table button[title="勾选符合当前筛选条件的所有原子"]');
    assert.deepEqual(await atomChecks(),[0,1,2]);
    await click('.swb-atom-table button[title="取消勾选所有原子"]');
    assert.deepEqual(await atomChecks(),[]);
    const clearImage=await canvasImage();
    await click(elementCheck);
    assert.deepEqual(await atomChecks(),[0,1],'element checkbox selects every atom in the group');
    assert.ok(await canvasImage()!==clearImage,'element checkbox highlights the canvas selection');
    await click('[data-atom-check="0"]');
    assert.equal(await cdp.eval('document.querySelector('+q(elementCheck)+').indeterminate'),true);
    await click('[data-element-group="Si"] > summary > strong');
    await wait('element group closes','!document.querySelector(\'[data-element-group="Si"]\').open');
    await click(elementCheck);
    assert.equal(await cdp.eval('document.querySelector(\'[data-element-group="Si"]\').open'),false,'group checkbox does not expand the group');
    await click('[data-element-group="Si"] > summary > strong');
    assert.deepEqual(await atomChecks(),[0,1]);

    await button('保存会话');
    const atomScreen=positions=>cdp.eval(`(() => {
        const key='rdt.structure.session.v1:'+JSON.stringify([${q(sid)},${q(overlapPath)}]);
        const camera=JSON.parse(localStorage.getItem(key)).camera;
        const rect=document.querySelector('.swb-view > canvas').getBoundingClientRect();
        const scale=Math.min(rect.width,rect.height)*.36*camera.zoom;
        return ${JSON.stringify(positions)}.map(position=>({x:rect.left+rect.width/2+camera.panX+scale*(position-camera.center[0])/camera.extent,
          y:rect.top+rect.height/2+camera.panY-scale*(8-camera.center[1])/camera.extent}));
    })()`);
    const press=async({x,y},modifiers=0)=>{
        await mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1,modifiers});
        await mouse('mouseReleased',x,y,{button:'left',clickCount:1,modifiers});
    };
    const dragSelect=async(x0,x1,y,modifiers=0)=>{
        await mouse('mousePressed',x0,y-15,{button:'left',buttons:1,clickCount:1,modifiers});
        await mouse('mouseMoved',x1,y+15,{button:'left',buttons:1,modifiers});
        assert.equal(await cdp.eval('document.querySelector(".swb-selection-rect").hidden'),false);
        await mouse('mouseReleased',x1,y+15,{button:'left',clickCount:1,modifiers});
        assert.equal(await cdp.eval('document.querySelector(".swb-selection-rect").hidden'),true);
    };
    const [leftPick,edgePick,rightPick]=await atomScreen([5,8,11]);
    await button('点选');
    await press(leftPick); assert.deepEqual(await atomChecks(),[0]);
    await press(rightPick,8); assert.deepEqual(await atomChecks(),[0,1]);
    await press(leftPick,8); assert.deepEqual(await atomChecks(),[1]);
    await press(edgePick,8);
    assert.match(await selectionStatus(),/1 个原子、1 条键/);
    assert.deepEqual(await atomChecks(),[1],'the atom table reflects atom selection only');
    await set('按元素筛选','Si');
    assert.match(await selectionStatus(),/1 个原子、1 条键/,'filtering keeps a bond that is still visible');
    await set('按元素筛选','O');
    assert.deepEqual(await atomChecks(),[]);
    assert.ok(await cdp.eval('document.querySelector(".swb-selection-status button[aria-keyshortcuts=Delete]").hidden'));
    await set('按元素筛选','');
    await press(rightPick);
    await tab('显示'); await set('原子不透明度 (%)',0);
    await atomTableTab();
    assert.deepEqual(await atomChecks(),[],'an atom that becomes transparent is removed from canvas selection');
    assert.ok(await cdp.eval('document.querySelector("[data-atom-check=\\"1\\"]").disabled'));
    await tab('显示'); await set('原子不透明度 (%)',100);
    await atomTableTab();
    await button('框选');
    await dragSelect(leftPick.x-12,edgePick.x-12,leftPick.y);
    assert.deepEqual(await atomChecks(),[0],'ordinary box selection replaces the previous selection');
    assert.match(await selectionStatus(),/1 个原子、1 条键/);
    await dragSelect(rightPick.x-10,rightPick.x+10,rightPick.y,8);
    await screenshot("44-canvas-selection", null, true);
    assert.deepEqual(await atomChecks(),[0,1],'Shift box selection adds to the previous selection');
    assert.match(await selectionStatus(),/2 个原子、1 条键/);
    await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    assert.deepEqual(await atomChecks(),[]);
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tr[data-hidden=true]").length'),2);
    await click('.swb-atom-table button[aria-label="还原原子 ID 1"]');
    await click('.swb-atom-table button[aria-label="还原原子 ID 2"]');
    await canvasImage(); assert.deepEqual(await centerPixel(),[219,0,41,255],'restoring atoms does not restore a visually deleted bond');
    await tab('显示'); await set('统一成键截断',6.1); await button('应用统一截断');
    await canvasImage(); assert.deepEqual(await centerPixel(),[5,255,49,255]);
    await atomTableTab(); await button('点选');
    await press(rightPick); await press(edgePick,8); await press(edgePick,8);
    assert.match(await selectionStatus(),/原子 #2/,'removing the active bond gives focus back to the remaining atom');
    await press(edgePick,8);
    await button('框选'); await button('保存会话');
    await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-atom-table tr[data-hidden=true]").length'),1);
    assert.deepEqual(await atomChecks(),[]);
    await button('关闭工作台');
    await cdp.eval('openStructure('+q(sid)+','+q(overlapPath)+',"extxyz")');
    await restoreQuick();
    await wait('saved mixed selection restored','document.querySelector(".swb-status")?.textContent.includes("已恢复")');
    assert.deepEqual(await atomChecks(),[1]);
    assert.match(await selectionStatus(),/1 个原子、1 条键/);
    assert.match(await selectionStatus(),/#1 Si – #2 Si/);
    assert.equal(await cdp.eval('[...document.querySelectorAll(".swb-pick-mode button")].find(button=>button.textContent==="框选").getAttribute("aria-pressed")'),'true');
    await button('关闭工作台');
    console.log('PASS: grouped atom checking, mixed Shift and box selection, linked deletion and session restore');

    const flaggedInput=['LAMMPS flagged fixture','','2 atoms','2 atom types','','0 10 xlo xhi','0 10 ylo yhi','0 10 zlo zhi',
        '','Atoms # atomic','','1 1 10.5 2.5 3.5 2 0 0','2 2 4 5 6 -1 0 0',''].join('\n');
    f.files.set(flaggedPath,flaggedInput);
    await cdp.eval('openStructure('+q(sid)+','+q(flaggedPath)+',"lammps-data")');
    await wait('flagged LAMMPS data rendered','document.querySelector(".swb-path")?.textContent.endsWith("/wrapped-flags.data") && document.querySelector(".swb-frame-label").textContent.includes("2 个原子")');
    await set('原始坐标的长度单位','angstrom');
    await set('X 方向 PBC','yes'); await set('Y 方向 PBC','no'); await set('Z 方向 PBC','no');
    await set('类型 → 元素（每行一条；覆盖同类型的文件元素）','1=Si\n2=O'); await button('应用补充信息');
    await chooseAtom(); assert.equal((await xyz())[0],10.5);
    await clickText('.swb summary','周期镜像与超胞');
    await cdp.eval('(()=>{const wrap='+field('回卷到原胞（仅显示）')+';if(!wrap.checked)wrap.click();})()');
    await chooseAtom(); assert.equal((await xyz())[0],10.5,'display wrapping keeps the editable source coordinate');
    await button('预览周期回卷'); await button('应用修改');
    assert.equal((await xyz())[0],.5);
    await set('格式','lammps-data'); await set('保存位置','local'); await set('小数位数',3);
    const priorFlagsExport=(await saves()).length;
    await button('导出');
    if (await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden')) await button('接受警告并导出');
    await wait('wrapped LAMMPS data exported','window.fixture.saves.length==='+(priorFlagsExport+1));
    const afterWrap=(await saves()).at(-1).text.match(/^1\s+1\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)/m);
    assert.ok(afterWrap,'exported LAMMPS atom row contains its image flags');
    const atomRowAfterWrap=afterWrap.slice(1).map(Number);
    assert.deepEqual(atomRowAfterWrap,[.5,2.5,3.5,3,0,0]);
    assert.equal(atomRowAfterWrap[0]+10*atomRowAfterWrap[3],30.5,'wrap and export retain the absolute unwrapped LAMMPS position');
    await button('撤销'); await chooseAtom(); assert.equal((await xyz())[0],10.5);
    await setRanges([[0,2],[0,1],[0,1]]);
    await wait('flagged supercell applied','document.querySelector(".swb-frame-label").textContent.includes("4 个原子")');
    const priorSupercellExport=(await saves()).length;
    await button('导出');
    if (await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden')) await button('接受警告并导出');
    await wait('flagged supercell exported','window.fixture.saves.length==='+(priorSupercellExport+1));
    const supercellData=(await saves()).at(-1).text;
    assert.match(supercellData,/^0\.000\s+20\.000\s+xlo\s+xhi/m);
    const supercellAtomRow=(id,type)=>supercellData.match(new RegExp('^'+id+'\\s+'+type+'\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s+(-?\\d+)\\s+(-?\\d+)\\s+(-?\\d+)','m'))?.slice(1).map(Number);
    assert.deepEqual(supercellAtomRow(1,1),[10.5,2.5,3.5,1,0,0]);
    assert.deepEqual(supercellAtomRow(3,1),[.5,2.5,3.5,2,0,0]);
    await button('撤销'); await chooseAtom(); assert.equal((await xyz())[0],10.5);
    assert.equal(f.files.get(flaggedPath),flaggedInput);
    await button('关闭工作台');
    console.log('PASS: image-flag-safe LAMMPS wrapping, supercell export and undo');

    f.files.set(crossingPath,'2\nLattice="8 0 0 0 8 0 0 0 8" pbc="T F F" Properties=species:S:1:pos:R:3\nSi 0.5 4 4\nO 7.1 4 4\n');
    const openCrossing=async()=>{
        await cdp.eval('openStructure('+q(sid)+','+q(crossingPath)+',"extxyz")');
        await wait('crossing bond fixture rendered','document.querySelector(".swb-path")?.textContent.endsWith("/crossing-endpoint.extxyz") && document.querySelector(".swb-frame-label").textContent.includes("2 个原子")');
    };
    await openCrossing();
    await clickText('.swb summary','周期镜像与超胞');
    assert.equal(await cdp.eval(field('a 轴终点')+'.value'),'1');
    await clickText('.swb summary','晶胞线框'); await button('恢复线框默认');
    await set('结构背景','black');await set('显示模式','ball-stick'); await set('投影','orthographic'); await set('从哪边看','2');await cdp.eval('document.querySelector("[data-apply-view]").click()');
    await clickText('.swb summary','原子外观'); await set('全部原子大小 (%)',100); await set('元素外观','O'); await set('颜色选择器','#ff25d7');
    await clickText('.swb summary','成键与键长');await clickText('.swb summary','键外观');
    await set('成键方式','mic');await set('键着色','uniform'); await set('键颜色','#157aaf');
    await set('统一成键截断',2);await button('应用统一截断');
    await canvasImage();
    // Orthographic +c: O at x=7.1 Å has its −a image at −0.9 Å. Auto-fit includes
    // the image; use the saved camera, not the center and radius of the bare cell.
    await button('保存会话');
    const endpoint=await cdp.eval(`(() => {
      const key='rdt.structure.session.v1:'+JSON.stringify([${q(sid)},${q(crossingPath)}]);
      const camera=JSON.parse(localStorage.getItem(key)).camera;
      const canvas=document.querySelector('.swb-view > canvas'),rect=canvas.getBoundingClientRect();
      const scale=Math.min(rect.width,rect.height)*.36*camera.zoom/camera.extent;
      const x=rect.width/2+camera.panX+scale*(7.1-8-camera.center[0]);
      const y=rect.height/2+camera.panY-scale*(4-camera.center[1]);
      return {x:rect.left+x,y:rect.top+y,px:x*canvas.width/rect.width,py:y*canvas.height/rect.height};
    })()`);
    const endpointInk=()=>cdp.eval(`(() => {
      const c=document.querySelector('.swb-view > canvas');
      const pixels=c.getContext('2d').getImageData(Math.round(${endpoint.px})-18,Math.round(${endpoint.py})-18,36,36).data;
      let count=0;
      for(let i=0;i<pixels.length;i+=4) if(pixels[i]>160 && pixels[i+1]<90 && pixels[i+2]>140) count++;
      return count;
    })()`);
    const selectEndpoint=async()=>{
        await mouse('mousePressed',endpoint.x,endpoint.y,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased',endpoint.x,endpoint.y,{button:'left',clickCount:1});
        assert.match(await cdp.eval('document.querySelector(".swb-selection-status").innerText'),/晶胞外原子.*ID 2.*\[-1, 0, 0\]/);
    };
    assert.ok((await endpointInk())>0,'automatic bond endpoint is actually painted');
    await selectEndpoint();
    await set('统一成键截断',.2);await button('应用统一截断');
    assert.equal(await cdp.eval(mirrorPickShown),false,'removing the parent bond clears an automatic endpoint selection');
    await set('统一成键截断',2);await button('应用统一截断');
    await selectEndpoint();await click('.swb-selection-status button[aria-keyshortcuts=Delete]');
    await canvasImage();
    assert.equal(await endpointInk(),0,'Delete hides the endpoint in the current view');
    assert.match(await cdp.eval('document.querySelector(".swb-view-info").innerText'),/1 个推断键/);
    await set('统一成键截断',2);await button('应用统一截断');
    await canvasImage();assert.equal(await endpointInk(),0,'reapplying a bond cutoff leaves an atom image deleted');
    await button('保存会话');await button('关闭工作台');await openCrossing();
    await restoreQuick();
    await wait('crossing endpoint session restored','document.querySelector(".swb-status")?.textContent.includes("已恢复")');
    assert.match(await cdp.eval('document.querySelector(".swb-outside-list").textContent'),/隐藏.*ID 2.*\[-1, 0, 0\]/);
    await canvasImage();assert.equal(await endpointInk(),0,'restoring the session keeps the endpoint hidden');
    const endpointImages=await cdp.eval('window.fixture.images.length');
    await clickText('.swb summary','导出结构图片');await button('保存图片');
    await wait('the view with the hidden crossing endpoint exports normally','window.fixture.images.length==='+(endpointImages+1));
    await atomTableTab();
    await click('.swb-atom-table button[aria-label="还原原子 2 的 1 个镜像"]');
    await canvasImage();assert.ok((await endpointInk())>0,'the original atom row restores its deleted mirror');
    await button('关闭工作台');
    console.log('PASS: automatic crossing endpoint is selectable, becomes stale only when removed, and its hide setting survives session and image export');
    }

    for (const [name,value] of Object.entries(cp2kFiles)) f.files.set(name,value);
    const initialCp2kLog=cp2kFiles[cp2kLog].replace(/ \*\*\*\* PROGRAM ENDED AT[^\n]+\n/,'')+(' '.repeat(96)+'\n').repeat(11300);
    f.files.set(cp2kLog,initialCp2kLog);
    f.deferTail();
    await cdp.eval('openDir('+q(sid)+','+q(root)+',false)');
    await wait('listing contains CP2K fixtures','[...document.querySelectorAll("#fileList .fileName")].some(node=>node.textContent==="custom-run-note")');
    await cdp.eval(`[...document.querySelectorAll('#fileList .file')].find(row=>row.querySelector('.fileName').textContent==='custom-run-note').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);
    await click('#cp2kFile');
    try {
        await wait('CP2K shows complete records while the file tail is still blocked',
            'document.querySelector(".cp2k-output .vout-status")?.textContent.includes("仍在索引") && document.querySelector(".cp2k-step-card .vout-reading")?.textContent.includes("步 1")');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
    } finally {f.releaseTail();}
    await wait('the English status keeps the name of the automatically linked energy file',
        'document.querySelector(".cp2k-output .vout-status")?.textContent==="Read thermodynamics."');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('CP2K right-click action loads an extensionless log and its advertised energy table',
        'document.querySelector(".cp2k-output .vout-status")?.textContent.includes("已读取 thermodynamics")');
    assert.match(await cdp.eval('document.querySelector(".cp2k-output .vout-chart-head").textContent'),/时间（ps）/);
    const cp2kField=label=>'[...document.querySelectorAll(".cp2k-output label")].find(node=>node.firstElementChild.textContent==='+q(label)+')?.control';
    const cp2kSet=(label,value)=>cdp.eval(`(()=>{const node=${cp2kField(label)};node.value=${q(String(value))};node.dispatchEvent(new Event("change",{bubbles:true}));})()`);
    const cp2kButton=label=>clickText('.cp2k-output button',label);
    const openCp2kMenu=filename=>cdp.eval(`[...document.querySelectorAll('#fileList .file')].find(row=>row.querySelector('.fileName').textContent===${q(filename)}).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);
    await cp2kSet('绘图项目','temperature');
    await wait('CP2K temperature curve is populated','document.querySelector(".cp2k-output .vout-reading").textContent.includes("303 K")');
    await screenshot("45-cp2k-md", null, true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('CP2K controls in English', 'document.querySelector(".cp2k-output").textContent.includes("Data sources")');
    await screenshot('84-cp2k-english', null, true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await cp2kButton('读取原子数据');
    await wait('CP2K force block can be read by atom index','document.querySelector(".cp2k-output .vout-atomic p").textContent.includes("0.3 / 0 / -0.4")');
    await cp2kButton('绘制此原子曲线');
    await wait('CP2K atomic force traces loaded','document.querySelector(".cp2k-output .vout-atomic p").textContent.includes("1 条记录")');
    assert.match(await cdp.eval('document.querySelector(".cp2k-output .vout-legend").textContent'),/Fx/);
    await cp2kSet('原子序号','2');
    await cp2kSet('原子数据','mulliken');
    await cp2kButton('绘制此原子曲线');
    await wait('the second atom has a separate trace label',
        'document.querySelector(".cp2k-output .vout-legend").textContent.includes("H #2")');
    const cp2kSaveCount=await cdp.eval('window.fixture.saves.length');
    await screenshot("46-cp2k-atomic", null, true);
    await cp2kButton('导出全部列 DAT');
    await wait('CP2K Origin DAT written','window.fixture.saves.length==='+String(cp2kSaveCount+1));
    const cp2kExport=(await saves()).at(-1);
    assert.match(cp2kExport.text,/^run_segment\tmode\tstep\ttime_fs.*temperature \[K\]/m);
    assert.match(cp2kExport.text,/atomF \[Ha\/bohr\]/);
    assert.match(cp2kExport.text,/# atomFx, atomFy, atomFz, atomF = H #1 from /);
    assert.match(cp2kExport.text,/# mullikenAtom = H #2 from /);
    await cp2kSet('原子序号','1');
    await clickText('.cp2k-output summary','从结果生成下一步');
    await cp2kSet('下一步任务','continue');
    await cp2kButton('生成下一步输入');
    await wait('MD restart is linked and previews inherited velocities',
        'document.querySelector(".cp2k-builder-preview")?.value.includes("RESTART_VEL TRUE")');
    assert.match(await cdp.eval('document.querySelector(".cp2k-builder-preview").value'), /RESTART_COUNTERS TRUE/);
    await clickText('.cp2k-builder button','关闭');
    await cp2kSet('同目录文件','raw-coordinates');
    await cp2kSet('文件类型','trajectory');
    await cp2kButton('读取配套文件');
    await wait('extensionless XYZ coordinates are matched','document.querySelector(".cp2k-output .vout-status").textContent.includes("已读取 raw-coordinates")');
    await clickText('.cp2k-output summary','当前步 · 三维结构');
    await wait('matched CP2K force and coordinate view is rendered',
        'document.querySelector(".cp2k-frame-inspector .vout-geometry")?.hidden===false');
    await click('.cp2k-output .review-results');
    await wait('CP2K review checks both coverage denominators',
        '["已配对的轨迹帧","主序列中有匹配坐标的记录"].every(s=>document.querySelector(".result-review")?.textContent.includes(s))');
    await screenshot('198-cp2k-review','.result-review',true);
    await click('.result-review button');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await click('.cp2k-output .review-results');
    await wait('English CP2K review checks both coverage denominators',
        '["Matched trajectory frames","Series records with matched coordinates"].every(s=>document.querySelector(".result-review")?.textContent.includes(s))');
    await wait('English force, spin and atom matching status preserve scientific units',
        '["Maximum absolute Mulliken spin 0.5 μB","Mulliken atom order or labels do not match","Main log forces (eV/Å)"].every(s=>document.querySelector(".cp2k-output")?.textContent.includes(s))');
    await screenshot('199-cp2k-review-en','.result-review',true);
    await click('.result-review button');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await clickText('.cp2k-output summary','当前步 · 收敛诊断');
    await wait('SCF inner iteration is visible','document.querySelector(".cp2k-scf-inspector .vout-caption")?.textContent.includes("1 次迭代")');
    await screenshot("47-cp2k-scf", ".cp2k-scf-inspector", true);
    await cdp.eval(`(()=>{const slider=${cp2kField('定位数据记录')};
        for (const index of [1,0,1]) {slider.value=String(index);slider.dispatchEvent(new Event('input'));}})()`);
    await wait('rapid scrubbing shows only the final matched geometry',
        'document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes("步 2") && document.querySelector(".cp2k-scf-inspector canvas")?.hidden');
    await cp2kButton('续跑与算例对比');
    const layerField=(label)=>'[...document.querySelectorAll("dialog[open] label")].find(node=>node.firstElementChild.textContent==='+q(label)+')?.control';
    const layerSet=(label,value)=>cdp.eval(`(()=>{const node=${layerField(label)};node.value=${q(value)};node.dispatchEvent(new Event("change"));})()`);
    await clickText('dialog[open] button','读取文件');
    await wait('timeline parsed primary log','document.querySelector("dialog[open] .vout-status")?.textContent.includes("已读取 custom-run-note")');
    await clickText('dialog[open] button','加入所选文件段');
    await layerSet('同目录文件',cp2kTail);
    await layerSet('文件格式','trajectory');
    await clickText('dialog[open] button','读取文件');
    await wait('timeline parsed separate trajectory','document.querySelector("dialog[open] .vout-status")?.textContent.includes("已读取 tail-coordinates.xyz")');
    await clickText('dialog[open] button','加入所选文件段');
    await wait('trajectory coverage extends past last printed MD log step',
        'document.querySelector("dialog[open] .cp2k-timeline-sources").textContent.includes("步 1–3")');
    await layerSet('选定的重启文件',cp2kRestart);
    await clickText('dialog[open] button','读取重启状态');
    await wait('the restart state remains independent of the log and coordinate coverage',
        'document.querySelector("dialog[open] .cp2k-project-pane").textContent.includes("显式起始步 4")');
    await screenshot("48-cp2k-restart", "dialog[open]", true);
    const enabledLayerButton=(label)=>`[...document.querySelectorAll('dialog[open] button')].some(node=>node.textContent===${q(label)} && !node.disabled)`;
    await layerSet('同目录文件',cp2kInput);
    assert.equal(await cdp.eval(enabledLayerButton('加入所选文件段')),false);
    await layerSet('文件格式','auto');
    await clickText('dialog[open] button','读取文件');
    await wait('invalid timeline source cannot bring back the previous add selection',
        'document.querySelector("dialog[open] .vout-status").textContent.includes("未找到") && !('+enabledLayerButton('加入所选文件段')+')');
    await clickText('dialog[open] button','导出时间轴 DAT');
    await wait('timeline exported the independent source records','window.fixture.saves.at(-1)?.name.endsWith("-timeline.dat")');
    assert.match((await saves()).at(-1).text,/trajectory\ttail-coordinates\.xyz\t3\t1\.5\t1\.5/);
    await screenshot("49-cp2k-timeline", "dialog[open]", true);
    await cdp.eval(`(()=>{const node=${layerField('此算例段的时间偏移（fs）')};node.value='0.25';node.dispatchEvent(new Event('input'));})()`);
    await clickText('dialog[open] button','更新已加入段的偏移');
    await clickText('dialog[open] button','保存到分析会话');
    await clickText('dialog[open] button','关闭');
    await clickText('.cp2k-output summary','结构关联');
    await cp2kSet('CP2K 输入文件','linked.inp');
    await cp2kButton('读取输入的写出设置');
    await wait('input output cadence and concrete coverage are shown together',
        'document.querySelector(".cp2k-output .cp2k-scan-table")?.textContent.includes("ADD_LAST NUMERIC") && document.querySelector(".cp2k-output .cp2k-scan-table")?.textContent.includes("已配对 2 条")');
    await cp2kSet('绘图项目','temperature');
    const chartSelector='.cp2k-output .vout-chart > canvas';
    const rect=await cdp.eval(`(()=>{const node=document.querySelector(${q(chartSelector)});node.scrollIntoView({block:"center"});return node.getBoundingClientRect().toJSON();})()`);
    // Begin in the plot and drag past its left edge to include the first sample.
    const x1=rect.x+rect.width*.58,x2=rect.x+35,y=rect.y+Math.min(65,rect.height/2);
    const drag=(type,x,extra)=>cdp.send('Input.dispatchMouseEvent',{type,x,y,...extra});
    await drag('mousePressed',x1,{button:'left',buttons:1,clickCount:1});
    await drag('mouseMoved',x2,{button:'left',buttons:1});
    await drag('mouseReleased',x2,{button:'left',buttons:0,clickCount:1});
    await cp2kButton('导出可见区间 DAT');
    await wait('plot brush exports its own physical range','window.fixture.saves.at(-1)?.name.endsWith("-cp2k-range.dat")');
    const rangeExport=(await saves()).at(-1).text;
    assert.match(rangeExport,/# visible ps /);
    assert.match(rangeExport,/# column temperature sources \/fixture\/thermodynamics/);
    assert.equal(rangeExport.split('\n').filter(line=>/^1\t/.test(line)).length,1);
    await cp2kButton('保存分析会话');
    await cp2kButton('关闭分析');
    await listing();await openCp2kMenu('custom-run-note');await click('#cp2kFile');
    await wait('restored session reloads companion paths and the saved time range',
        'document.querySelector(".cp2k-output .vout-status")?.textContent.includes("已恢复保存") && [...document.querySelectorAll(".cp2k-output button")].some(button=>button.textContent==="显示全范围"&&!button.disabled)');
    assert.equal(await cdp.eval(cp2kField('CP2K 输入文件')+'.value'),'linked.inp');
    await cp2kButton('续跑与算例对比');
    await wait('restored timeline reloads the exact recorded source','document.querySelector("dialog[open] .cp2k-timeline-sources")?.textContent.includes("tail-coordinates.xyz")');
    assert.match(await cdp.eval('document.querySelector("dialog[open] .cp2k-timeline-sources").textContent'),/偏移 0\.25 fs/);
    await clickText('dialog[open] button','关闭');
    const scanCalls=f.calls.length;
    f.files.set(cp2kLog,initialCp2kLog+' MD| Step number    3\n MD| Time [fs]    1.5\n MD| Potential energy [hartree]    -2.8\n MD| *******\n');
    await cp2kButton('刷新');
    await wait('append refresh retains the plot range and previous cursor',
        'document.querySelector(".cp2k-output .vout-status")?.textContent.includes("增量更新") && document.querySelector(".cp2k-output input[type=range]").max==="2"');
    assert.equal(await cdp.eval(cp2kField('定位数据记录')+'.value'),'0');
    const readCalls=f.calls.slice(scanCalls).filter(call=>call.action==='structureChunk' && call.args.path===cp2kLog);
    assert.ok(readCalls.some(call=>call.args.offset===Buffer.byteLength(initialCp2kLog)),'refresh reads the appended suffix');
    assert.ok(f.calls.slice(scanCalls).some(c=>c.action==='structureDigest' && c.args.length===Buffer.byteLength(initialCp2kLog)),'verify every byte of old CP2K prefix on host');
    assert.ok(readCalls.reduce((sum,call)=>sum+call.args.length,0)<32000,'only the suffix crosses the connection');
    await cp2kButton('关闭分析');await listing();await openCp2kMenu('custom-run-note');await click('#cp2kFile');
    await wait('the saved view flags a changed source','document.querySelector(".cp2k-output .vout-status")?.textContent.includes("需重新核对")');
    await cp2kButton('续跑与算例对比');
    await wait('a changed timeline file requires reconfirming the affected segment offset',
        'document.querySelector("dialog[open] .vout-status")?.textContent.includes("暂用 0 fs")');
    assert.doesNotMatch(await cdp.eval('document.querySelector("dialog[open] .cp2k-timeline-sources").textContent'),/偏移 0\.25 fs/);
    await clickText('dialog[open] button','关闭');
    await cp2kButton('投影态密度');
    await layerSet('PDOS 文件',cp2kPdos);
    await clickText('dialog[open] button','读取 PDOS');
    await wait('CP2K PDOS recognized','document.querySelector("dialog[open] .vout-status")?.textContent.includes("1 个可绘制")');
    await clickText('dialog[open] button','加入比较');
    await clickText('dialog[open] button','导出 DAT');
    await wait('projected DOS saved','window.fixture.saves.at(-1)?.name.endsWith("-pdos.dat")');
    assert.match((await saves()).at(-1).text,/dos0_states_per_eV/);
    const oldPdos=(await saves()).at(-1).text;
    await cdp.eval(`(()=>{const input=${layerField('高斯 σ（eV）')};input.value='0.3';input.dispatchEvent(new Event("input"));})()`);
    assert.equal(await cdp.eval(enabledLayerButton('导出 DAT')),false);
    await clickText('dialog[open] button','更新绘图');
    await screenshot("50-cp2k-pdos", "dialog[open]", true);
    await clickText('dialog[open] button','导出 DAT');
    await wait('PDOS DAT contains the parameters actually used for the curve',
        'window.fixture.saves.at(-1)?.text.includes("sigma_eV 0.3")');
    assert.notEqual((await saves()).at(-1).text.split('\n').find(line=>line.startsWith('0.0000000000\t')),
        oldPdos.split('\n').find(line=>line.startsWith('0.0000000000\t')));
    await cdp.eval(`(()=>{const input=${layerField('指定路径（可选）')};input.value=${q(cp2kInput)};input.dispatchEvent(new Event("input"));})()`);
    await clickText('dialog[open] button','读取 PDOS');
    await wait('a failed PDOS read cannot add a previous block',
        'document.querySelector("dialog[open] .vout-status").textContent.includes("没有读到") && !('+enabledLayerButton('加入比较')+')');
    assert.equal(await cdp.eval(enabledLayerButton('导出 DAT')),true);
    await clickText('dialog[open] button','关闭');
    if (!await cdp.eval(`(${cp2kField('CP2K 输入文件')}).closest('details').open`)) await clickText('.cp2k-output summary','结构关联');
    await cp2kSet('CP2K 输入文件','linked.inp');
    await cdp.eval(`(()=>{const slider=${cp2kField('定位数据记录')};slider.value='1';slider.dispatchEvent(new Event('input'));})()`);
    await cp2kButton('在结构工作台查看此步');
    await wait('CP2K time series opens verified structure frame','document.querySelector(".swb-status")?.textContent.includes("已匹配 CP2K 轨迹步 2")');
    await chooseAtom();
    assert.match(await cdp.eval('document.querySelector(".swb-atom-constraints").parentElement.textContent'),/a 可移动/);
    const pairBefore=await cdp.eval('window.fixture.batches.length');
    await set('格式','cp2k');
    await button('导出');await button('接受警告并导出');
    await screenshot("51-cp2k-structure-export", ".swb-export", true);
    await wait('paired CP2K output writes both files','window.fixture.batches.length==='+String(pairBefore+1));
    const pair=await cdp.eval('window.fixture.batches.at(-1)');
    assert.equal(pair.length,2);
    assert.match(pair[0].name,/\.inc$/);assert.match(pair[0].text,/&CELL[\s\S]+&COORD/);
    assert.match(pair[1].name,/-fixed\.inp$/);assert.match(pair[1].text,/COMPONENTS_TO_FIX XZ/);
    await set('CP2K 坐标表示','fractional');await set('文件名前缀','aimd-snapshot');
    await cdp.eval(`[${field('固定原子片段')},${field('KIND 元素映射')}].forEach(node=>node.click())`);
    await button('导出');
    await wait('CP2K review includes the names and the omitted constraints',
        'document.querySelector(".swb-review").innerText.includes("aimd-snapshot-kind.inc") && document.querySelector(".swb-review").innerText.includes("省略")');
    await screenshot('149-cp2k-export-options','.swb-export',true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English CP2K export options','document.querySelector(".swb-export").innerText.includes("KIND element mapping")');
    await screenshot('150-cp2k-export-options-en','.swb-export',true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await button('接受警告并导出');
    await wait('custom CP2K files saved','window.fixture.batches.length==='+String(pairBefore+2));
    const scaledPair=await cdp.eval('window.fixture.batches.at(-1)');
    assert.deepEqual(scaledPair.map(file=>file.name),['aimd-snapshot.inc','aimd-snapshot-kind.inc']);
    assert.match(scaledPair[0].text,/SCALED TRUE/);assert.match(scaledPair[1].text,/ELEMENT /);
    await button('生成 CP2K 输入');
    await wait('CP2K visual generator opens from current frame','document.querySelector("dialog.cp2k-builder")?.open===true');
    assert.match(await cdp.eval('document.querySelector(".cp2k-builder-status").textContent'),/价电子数/);
    const builderField=label=>'[...document.querySelectorAll(".cp2k-builder label")].find(node=>node.firstElementChild?.textContent==='+q(label)+')?.control';
    const chooseInputTask=require('./input-job-driver.cjs')(cdp,wait);
    const builderSet=(label,value)=>label==='计算任务'?chooseInputTask('cp2k',value):cdp.eval(`(()=>{const node=${builderField(label)};node.value=${q(String(value))};node.dispatchEvent(new Event("input",{bubbles:true}));})()`);
    await clickText('.cp2k-builder [role=tab]','电子结构');
    await builderSet('自旋多重度',2);
    await clickText('.cp2k-builder .rdt-pane.is-active summary','截断能建议');
    await wait('element-aware grid advice appears',
        'document.querySelector(".cp2k-builder .rdt-pane.is-active")?.innerText.includes("当前体系的经验初值")');
    await clickText('.cp2k-builder button','采用经验初值');
    await screenshot('176-cp2k-grid-starting-values',null,true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English grid recommendation',
        'document.querySelector(".cp2k-builder .rdt-pane.is-active")?.innerText.includes("Use suggested starting values")');
    await screenshot('177-cp2k-grid-starting-values-en',null,true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    assert.match(await cdp.eval(`(() => {
        const cutoff=${builderField('CUTOFF（Ry）')};
        cutoff.dispatchEvent(new PointerEvent('pointerenter'));
        return document.querySelector(".cp2k-builder-help").textContent;
    })()`),/最细实空间网格.*300、400、500/);
    await clickText('.cp2k-builder .rdt-pane.is-active .cp2k-reference button','取值参考');
    assert.match(await cdp.eval('document.querySelector(".cp2k-builder .rdt-pane.is-active .cp2k-builder-guide").innerText'),/1e-8/);
    await screenshot('151-cp2k-numeric-guide','.cp2k-builder .rdt-pane.is-active .cp2k-builder-guide',true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English CP2K guidance','document.querySelector(".cp2k-builder .rdt-pane.is-active").innerText.includes("Parameter value guide")');
    await screenshot('152-cp2k-numeric-guide-en','.cp2k-builder .rdt-pane.is-active .cp2k-builder-guide',true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await clickText('.cp2k-builder [role=tab]','计算参数');
    await builderSet('时间步长（fs）',.25);
    await wait('input preview updates for MD with a linked structure',
        'document.querySelector(".cp2k-builder-preview").value.includes("TIMESTEP [fs] 0.25")');
    await clickText('.cp2k-builder [role=tab]','输出');
    assert.equal(await cdp.eval(builderField('位置轨迹间隔（步）')+'.value'),'1','the linked trajectory cadence is loaded before editing');
    assert.match(await cdp.eval('document.querySelector(".cp2k-builder-preview").value'),/&TRAJECTORY\s+ADD_LAST NUMERIC\s+&EACH\s+MD 1\b/);
    await builderSet('位置轨迹间隔（步）',7);
    await builderSet('逐帧晶胞间隔（步）',14);
    await wait('independent CP2K file cadences are exported',`/TRAJECTORY ON[\\s\\S]*?MD 7/.test(document.querySelector(".cp2k-builder-preview").value)
        && /CELL ON[\\s\\S]*?MD 14/.test(document.querySelector(".cp2k-builder-preview").value)`);
    await clickText('.cp2k-builder [role=tab]','其他');
    await clickText('.cp2k-builder [role=tab]','项目导出');
    await wait('builder ZIP lists modular input and target data',
        'document.querySelector(".cp2k-builder .rdt-pane.is-active").innerText.includes("structure.inc")');
    await clickText('.cp2k-builder button','导出完整项目 ZIP');
    await wait('complete project saved','window.fixture.archives.at(-1)?.name.endsWith("-project.zip")');
    assert.match(await cdp.eval('window.fixture.archives.at(-1).text'), /manifest\.json/);
    await screenshot('178-cp2k-project-export',null,true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English project export','document.querySelector(".cp2k-builder .rdt-pane.is-active").innerText.includes("Attach dependency files")');
    await screenshot('179-cp2k-project-export-en',null,true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await clickText('.cp2k-builder [role=tab]','计算参数');
    await screenshot('80-builder-controls', null, true);
    await screenshot('08-cp2k-input');
    const builderSaves=await cdp.eval('window.fixture.saves.length');
    await clickText('.cp2k-builder button','导出 .inp');
    await wait('full CP2K input was saved','window.fixture.saves.length==='+String(builderSaves+1));
    const generated=(await saves()).at(-1);
    assert.match(generated.name,/\.inp$/);assert.match(generated.text,/RUN_TYPE MD/);
    assert.match(generated.text,/COMPONENTS_TO_FIX XZ/);assert.match(generated.text,/UKS TRUE/);
    await clickText('.cp2k-builder [role=tab]','其他');
    await clickText('.cp2k-builder [role=tab]','预检与扫描');
    await clickText('.cp2k-builder summary','CP2K 9.1 预检');
    await clickText('.cp2k-builder button','检查当前输入');
    await wait('generated input renders the CP2K check result',
        'document.querySelector(".cp2k-check-result")?.textContent.includes("语法检查通过")');
    await wait('per-kind results identify the source and valence',
        'document.querySelector(".cp2k-library-report")?.textContent.includes("/fixture/cp2k data/GTH_POTENTIALS:17")');
    await screenshot('182-cp2k-kind-library','.cp2k-library-report',true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English per-kind results','document.querySelector(".cp2k-library-report")?.textContent.includes("KIND library verification")');
    await screenshot('183-cp2k-kind-library-en','.cp2k-library-report',true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    const chooseCheckMode=mode=>cdp.eval(`(() => {
        const field=${builderField('运行位置')};
        field.value=${q(mode)};
        field.dispatchEvent(new Event('change'));
    })()`);
    await chooseCheckMode('wsl');
    await wait('switching the preflight target clears the prior syntax and KIND reports',
        'document.querySelector(".cp2k-check-result")?.hidden && document.querySelector(".cp2k-library-report")?.hidden');
    await builderSet('Linux 工作目录','/fixture/missing folder');
    await clickText('.cp2k-builder button','检查当前输入');
    await wait('WSL preflight shows the setup error from the desktop bridge',
        'document.querySelector(".cp2k-check-result")?.textContent.includes("WSL 无法进入指定的 Linux 工作目录。")');
    await screenshot('89-wsl-preflight','.cp2k-check-result',true);
    await builderSet('Linux 工作目录','/fixture/calculation with spaces');
    await clickText('.cp2k-builder button','检查当前输入');
    await wait('an updated WSL directory allows a fresh check',
        'document.querySelector(".cp2k-check-result")?.textContent.includes("语法检查通过")');
    assert.equal(await cdp.eval('window.fixture.wslChecks.at(-1).directory'),'/fixture/calculation with spaces');
    assert.match(await cdp.eval('window.fixture.wslChecks.at(-1).text'),/RUN_TYPE MD/);
    await clickText('.cp2k-builder [role=tab]','计算参数');
    await builderSet('时间步长（fs）',.5);
    await wait('editing the generated input clears the previous WSL result',
        'document.querySelector(".cp2k-builder-preview")?.value.includes("TIMESTEP [fs] 0.5") && document.querySelector(".cp2k-check-result")?.hidden');
    await chooseCheckMode('remote');
    await clickText('.cp2k-builder [role=tab]','体系');
    await builderSet('计算任务','ENERGY_FORCE');
    await clickText('.cp2k-builder [role=tab]','电子结构');
    await builderSet('交换关联泛函','HSE06');
    await wait('HSE06 preview writes short-range potential',
        'document.querySelector(".cp2k-builder-preview")?.value.includes("POTENTIAL_TYPE SHORTRANGE")');
    await builderSet('总电荷',-1);
    await builderSet('自旋多重度',1);
    await cdp.eval(`(() => { const uks=${builderField('启用 UKS')}; if (uks.checked) uks.click(); ${builderField('启用 ADMM')}.click(); })()`);
    await builderSet('AUX_FIT 辅助基组','cFIT3');
    await wait('ADMM preview writes orbital and auxiliary roles',
        'document.querySelector(".cp2k-builder-preview")?.value.includes("BASIS_SET AUX_FIT cFIT3")');
    await screenshot('184-cp2k-hybrid','.cp2k-builder .rdt-pane.is-active details:nth-of-type(2)',true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English hybrid controls','document.querySelector(".cp2k-builder .rdt-pane.is-active").textContent.includes("Hybrid functionals and ADMM")');
    await screenshot('185-cp2k-hybrid-en','.cp2k-builder .rdt-pane.is-active details:nth-of-type(2)',true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await clickText('.cp2k-builder [role=tab]','其他');
    await clickText('.cp2k-builder [role=tab]','预检与扫描');
    await clickText('.cp2k-builder button','检查当前输入');
    await wait('Hybrid preflight shows the auxiliary basis and target Libint capability',
        'document.querySelector(".cp2k-library-report")?.textContent.includes("包含 Libint") && document.querySelector(".cp2k-library-report")?.textContent.includes("cFIT3")');
    await clickText('.cp2k-builder [role=tab]','电子结构');
    await cdp.eval(`${builderField('启用 ADMM')}.click()`);
    await builderSet('总电荷',0);
    await builderSet('自旋多重度',2);
    await cdp.eval(`${builderField('启用 UKS')}.click()`);
    await builderSet('交换关联泛函','PBE0');
    await wait('periodic PBE0 includes the truncated potential and long-range correction',
        'document.querySelector(".cp2k-builder-preview")?.value.includes("PBE_HOLE_T_C_LR")');
    await builderSet('交换关联泛函','PBE');
    await clickText('.cp2k-builder [role=tab]','其他');
    await clickText('.cp2k-builder [role=tab]','预检与扫描');
    await clickText('.cp2k-builder summary','生成收敛测试算例');
    await cdp.eval('document.querySelector(".cp2k-builder input[placeholder=\\\"例如 300, 400, 500\\\"]").value="300,400"');
    await screenshot("52-cp2k-scan-builder", null, true);
    await clickText('.cp2k-builder button','导出扫描项目 ZIP');
    await wait('scan archive saved','window.fixture.archives.at(-1)?.name.endsWith("-scan.zip")');
    assert.match(await cdp.eval('window.fixture.archives.at(-1).text'), /case-002\/input.inp/);
    await clickText('.cp2k-builder [role=tab]','体系');await builderSet('计算任务','MD');
    await clickText('.cp2k-builder button','在项目编辑器中定制');
    const projectField=label=>'[...document.querySelectorAll(".cp2k-project-editor label")].find(node=>node.firstElementChild.textContent==='+q(label)+')?.control';
    const projectSelect=(label,value)=>cdp.eval(`(()=>{const node=${projectField(label)};node.value=${q(value)};node.dispatchEvent(new Event("change"));})()`);
    await wait('generated input opens in the structure project editor','document.querySelector(".cp2k-project-editor [aria-selected=true]")?.textContent==="结构同步"');
    await wait('structure sync has a rendered 3D viewport','(document.querySelector(".cp2k-project-sync-preview canvas")?.width ?? 0)>100');
    await projectSelect('工作台原子组','0');
    await projectSelect('固定的晶格轴','Y');
    await clickText('.cp2k-project-editor button','加入本次结构改动');
    await wait('the workbench selection becomes a group operation','!!document.querySelector(".cp2k-project-group-row")');
    await clickText('.cp2k-project-editor button','预览并暂存结构改动');
    await wait('atom group from workbench is reflected in the project diff','document.querySelector(".cp2k-project-editor .cp2k-project-diff")?.textContent.includes("COMPONENTS_TO_FIX XYZ")');
    await screenshot("53-project-sync", null, true);
    await clickText('.cp2k-project-editor button','关闭');
    await clickText('.cp2k-builder:not(.cp2k-project-editor) button','关闭');
    await button('编辑 CP2K 项目');
    await wait('workbench binds linked.inp as its editable CP2K project','document.querySelector(".cp2k-project-editor header p")?.textContent.endsWith("/linked.inp")');
    await clickText('.cp2k-project-editor [role=tab]','片段库');
    await clickText('.cp2k-project-editor summary','整套项目模板');
    await cdp.eval(`(() => { const name=${projectField('项目模板名')}; name.value="fixture-template"; })()`);
    await clickText('.cp2k-project-editor button','保存当前项目为本机模板');
    await wait('whole-input template is saved locally','localStorage.getItem("rdt.cp2k.templates.v1")?.includes("fixture-template")');
    await clickText('.cp2k-project-editor [role=tab]','结构同步');
    await cdp.eval(`(()=>{const coords=${projectField('坐标与原子种类')},cell=${projectField('晶胞向量')};
        coords.checked=false;cell.checked=true;})()`);
    await clickText('.cp2k-project-editor button','预览并暂存结构改动');
    await wait('geometry-only editing preserves topology references','document.querySelector(".cp2k-project-editor .cp2k-project-diff")?.textContent.includes("A [angstrom]")');
    await clickText('.cp2k-project-editor button','关闭');
    await button('生成 CP2K 输入');
    await wait('reopened builder shows the template action',
        '[...document.querySelectorAll("dialog.cp2k-builder[open] button")].some(node=>node.textContent==="复用本机 CP2K 模板" && !node.disabled && !node.closest("[hidden]"))');
    await clickText('.cp2k-builder button','复用本机 CP2K 模板');
    await wait('local template chooser is open','document.querySelector(".cp2k-template-dialog")?.open');
    await clickText('.cp2k-template-dialog button','打开模板副本');
    await wait('stored template opens as a separate project','document.querySelector(".cp2k-project-editor header p")?.textContent.includes("fixture-template")');
    await cdp.eval(`(() => { const coordinates=${projectField('坐标与原子种类')}, name=${projectField('新的 PROJECT 名称（可选）')};
        coordinates.checked=false;name.value="new-project"; })()`);
    await clickText('.cp2k-project-editor button','预览并暂存结构改动');
    await wait('template stage uses the new name','document.querySelector(".cp2k-project-editor .cp2k-project-diff")?.textContent.includes("PROJECT new-project")');
    await clickText('.cp2k-project-editor button','关闭');
    await clickText('.cp2k-builder:not(.cp2k-project-editor) button','关闭');
    await button('关闭工作台');
    await listing();
    await wait('remote storage capacity is visible','document.querySelector("#fileSystemCapacity")?.textContent.includes("2.00 TiB / 8.00 TiB")');
    await screenshot('180-remote-capacity','#fileSystemCapacity',true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English remote storage capacity','document.querySelector("#fileSystemCapacity")?.textContent.includes("File system used / total")');
    await screenshot('181-remote-capacity-en','#fileSystemCapacity',true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('the sidebar uses the running package version',
        'document.querySelector("#sidebar .foot")?.textContent.startsWith("v'+fixtureVersion+' · ")');
    await nav('设置');
    await click('#disconnect');
    await wait('disconnect finishes','document.querySelector("#messages")?.textContent.includes("已断开连接")');
    await nav('文件');
    await listing();
    await wait('the previous session capacity is no longer cached',
        'document.querySelector("#fileSystemCapacity")?.textContent.includes("3.00 TiB / 8.00 TiB")');
    await openCp2kMenu('linked.inp');await clickText('#modal button','编辑 CP2K 输入');
    await wait('source-preserving editor opened','document.querySelector(".cp2k-project-editor")?.open');
    await wait('full CP2K 9.1 keyword catalog is loaded','[...document.querySelectorAll(".cp2k-project-editor .cp2k-project-key")].some(node=>node.textContent==="PRINT_LEVEL")');
    await clickText('.cp2k-project-editor .cp2k-project-key','RUN_TYPE');
    await cdp.eval('document.querySelector(".cp2k-project-editor input[aria-label=参数新值]").value="GEO_OPT"');
    await clickText('.cp2k-project-editor button','暂存参数改动');
    await wait('changed keyword is shown in the project diff','document.querySelector(".cp2k-project-editor .cp2k-project-diff")?.textContent.includes("RUN_TYPE GEO_OPT")');
    await clickText('.cp2k-project-editor [role=tab]','原文');
    await cdp.eval(`(()=>{const node=document.querySelector(".cp2k-project-source");
        node.value=node.value.replace("RUN_TYPE GEO_OPT",${q('RUN_TYPE GEO_OPT\n PRINT_LEVEL LOW')});node.dispatchEvent(new Event("input"));})()`);
    await screenshot("54-project-source", null, true);
    await clickText('.cp2k-project-editor button','暂存原文改动');
    await wait('staged text and keyword edits compose','document.querySelector(".cp2k-project-editor .cp2k-project-diff")?.textContent.includes("PRINT_LEVEL LOW")');
    await clickText('.cp2k-project-editor [role=tab]','原文');
    await cdp.eval(`(()=>{const node=document.querySelector(".cp2k-project-source");
        node.value=node.value.replace("PRINT_LEVEL LOW",${q('PRINT_LEVEL LOW\n TYPO_TEST 42')});node.dispatchEvent(new Event("input"));})()`);
    await clickText('.cp2k-project-editor button','暂存原文改动');
    await clickText('.cp2k-project-editor [role=tab]','预检');
    await clickText('.cp2k-project-editor button','检查当前输入');
    await wait('CP2K preflight provides a clickable location in the original draft',
        '[...document.querySelectorAll(".cp2k-project-editor button")].some(button=>button.textContent==="linked.inp · 第 4 行")');
    await screenshot("55-project-preflight", null, true);
    await clickText('.cp2k-project-editor [role=tab]','原文');
    await cdp.eval(`(()=>{const node=document.querySelector(".cp2k-project-source");
        node.value=node.value.replace("TYPO_TEST 42","! removed invalid keyword");node.dispatchEvent(new Event("input"));})()`);
    await wait('editing the draft clears its completed syntax report and diagnostic links',
        'document.querySelector(".cp2k-project-editor .cp2k-library-report + .cp2k-check-result")?.hidden && ![...document.querySelectorAll(".cp2k-project-editor button")].some(button=>button.textContent==="linked.inp · 第 4 行")');
    await clickText('.cp2k-project-editor button','恢复到暂存版本');
    await clickText('.cp2k-project-editor [role=tab]','预检');
    await clickText('.cp2k-project-editor button','检查当前输入');
    await wait('running the check again restores its diagnostic link',
        '[...document.querySelectorAll(".cp2k-project-editor button")].some(button=>button.textContent==="linked.inp · 第 4 行")');
    await clickText('.cp2k-project-editor button','linked.inp · 第 4 行');
    assert.match(await cdp.eval('(()=>{const area=document.querySelector(".cp2k-project-source");return area.value.slice(area.selectionStart,area.selectionEnd);})()'),/TYPO_TEST/);
    await clickText('.cp2k-project-editor button','撤销上一次暂存');
    if (screenshotDir) {
        await clickText('.cp2k-project-editor [role=tab]','参数树');
        await screenshot('81-project-tree', null, true);
    }
    if (process.env.RDT_CAPTURE_CP2K_UI) {
        await clickText('.cp2k-project-editor [role=tab]','参数树');
        const screenshot=await cdp.send('Page.captureScreenshot',{format:'png'});
        await fs.writeFile(process.env.RDT_CAPTURE_CP2K_UI,Buffer.from(screenshot.data,'base64'));
    }
    await clickText('.cp2k-project-editor button','保存项目副本 ZIP');
    await wait('edited input archive saved','window.fixture.archives.at(-1)?.name.endsWith("-edited.zip")');
    assert.match(await cdp.eval('window.fixture.archives.at(-1).text'), /RUN_TYPE GEO_OPT/);
    await clickText('.cp2k-project-editor button','关闭');
    await wait('custom silicon input is listed','[...document.querySelectorAll("#fileList .fileName")].some(node=>node.textContent==="silicon.inp")');
    await openCp2kMenu('silicon.inp');await click('#cp2kGeometry');
    await wait('CP2K geometry opens from the file menu','!!document.querySelector(".swb-frame-label")');
    await button('生成 CP2K 输入');
    await wait('CELL_OPT is rebuilt from its own parameters','document.querySelector("dialog.cp2k-builder .cp2k-builder-preview")?.value.includes("EXTERNAL_PRESSURE [bar] 50000")');
    await clickText('.cp2k-builder [role=tab]','计算参数');
    for (const [label,value] of [['外压（bar）',50000],['压力容差（bar）',50],['最大梯度阈值',1e-5]]) {
        assert.equal(await cdp.eval(builderField(label)+'.valueAsNumber'),value,label);
    }
    assert.equal(await cdp.eval(builderField('约束晶胞分量')+'.value'),'XY');
    assert.equal(await cdp.eval(builderField('保持晶胞夹角')+'.checked'),true);
    await clickText('.cp2k-builder [role=tab]','电子结构');
    assert.equal(await cdp.eval(builderField('CUTOFF（Ry）')+'.valueAsNumber'),600);
    assert.equal(await cdp.eval(builderField('KIND 专属赝势库')+'.value'),'data/Si_POTENTIALS');
    const showKindSource=()=>cdp.eval(`(() => {
        const input=document.querySelector('.cp2k-builder .cp2k-builder-kinds > label input');
        input.focus();input.scrollIntoView({block:'center'});
        const preview=document.querySelector('.cp2k-builder-preview');
        const line=preview.value.split('\\n').findIndex(row=>row.includes('&KIND Si'));
        preview.scrollTop=Math.max(0,line)*parseFloat(getComputedStyle(preview).lineHeight);
    })()`);
    await showKindSource();
    await screenshot('188-cp2k-kind-source','.cp2k-builder-kinds',true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English KIND source field','document.querySelector(".cp2k-builder-kinds")?.innerText.includes("KIND-specific potential file")');
    assert.doesNotMatch(await cdp.eval('document.querySelector(".cp2k-builder-kinds").innerText'),/[\u3400-\u9fff]/u);
    await showKindSource();
    await screenshot('189-cp2k-kind-source-en','.cp2k-builder-kinds',true);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await builderSet('KIND 专属赝势库','data/Si_v2');
    await wait('an edited specific potential path is in the preview','document.querySelector(".cp2k-builder-preview")?.value.includes("data/Si_v2")');
    await clickText('.cp2k-builder button','导出 .inp');
    await wait('the saved cell optimization uses the edited potential','window.fixture.saves.at(-1)?.text.includes("data/Si_v2")');
    const siliconText=(await saves()).at(-1).text;
    assert.match(siliconText,/CONSTRAINT XY\s+KEEP_ANGLES TRUE/);
    assert.match(siliconText,/EXTERNAL_PRESSURE \[bar\] 50000/);
    assert.match(siliconText,/POTENTIAL_FILE_NAME "GTH_POTENTIALS"[\s\S]*&KIND Si[\s\S]*POTENTIAL_FILE_NAME "data\/Si_v2"/);
    await clickText('.cp2k-builder button','关闭');await button('关闭工作台');await listing();
    console.log('PASS: CP2K CELL_OPT field inheritance, unit conversion, custom KIND library editing and export');
    await openCp2kMenu('scan.json');await click('#cp2kFile');
    await wait('scan manifest compares both case logs','document.querySelector(".cp2k-scan-table tbody")?.rows.length===2');
    assert.match(await cdp.eval('document.querySelector(".cp2k-scan-table").textContent'),/0\.272113862/);
    await screenshot("56-scan-results", null, true);
    await clickText('.vout button','导出 DAT');
    await wait('scan DAT saved','window.fixture.saves.at(-1)?.name.endsWith("-convergence.dat")');
    assert.match((await saves()).at(-1).text,/force_delta_rms_eV_per_A/);
    await clickText('.vout button','关闭分析');
    await wait('file list is back before selecting NEB','[...document.querySelectorAll("#fileList .fileName")].some(node=>node.textContent==="band-note")');
    await openCp2kMenu('band-note');await click('#cp2kFile');
    await wait('BAND log offers the energy profile','document.querySelector(".cp2k-output") && [...document.querySelectorAll(".cp2k-output button")].some(node=>node.textContent==="NEB 能量剖面"&&!node.hidden)');
    await cp2kButton('NEB 能量剖面');
    await screenshot("57-neb", "dialog[open]", true);
    await clickText('dialog[open] button','导出当前剖面 DAT');
    await wait('NEB profile saved','window.fixture.saves.at(-1)?.name.endsWith("-neb.dat")');
    assert.match((await saves()).at(-1).text,/replica\tpath_bohr\tenergy_Ha/);
    await clickText('dialog[open] button','用此图像生成振动输入');
    await wait('NEB replica opens the vibrational input generator',
        'document.querySelector("dialog[open] .cp2k-builder-preview")?.value.includes("RUN_TYPE VIBRATIONAL_ANALYSIS")');
    await clickText('dialog[open] button','关闭');await button('关闭工作台');await listing();

    async function scienceFile(name) {
        await openCp2kMenu(name);await click('#cp2kFile');
        await wait('scientific file opens its panel','!!document.querySelector("dialog.cp2k-builder[open]")');
    }
    async function closeScience() {
        await clickText('dialog[open] button','关闭');await clickText('#app button','返回文件');await listing();
    }
    await scienceFile('field.cube');
    await wait('CUBE renders signed isosurfaces and a grid slice',
        'document.querySelector("dialog[open] .cube-field-content .vout-caption")?.textContent.includes("个面片")');
    assert.doesNotMatch(await cdp.eval('document.querySelector("dialog[open] .cube-field-content .vout-caption").textContent'),/^0 个面片/);
    await screenshot("58-cube", "dialog[open]", true);
    await clickText('dialog[open] button','导出切片 DAT');
    await wait('CUBE slice includes Cartesian coordinates','window.fixture.saves.at(-1)?.text.includes("x_A\ty_A\tz_A\tvalue")');
    const cubeSliceRows=(await cdp.eval('window.fixture.saves.at(-1).text')).trim().split('\n')
        .filter(line=>/^\d+\t/.test(line)).map(line=>line.split('\t').map(Number));
    assert.equal(cubeSliceRows.length,4);
    for(const [, ,x,,,value] of cubeSliceRows) assert.equal(value,x===0 ? -1 : 1);
    await closeScience();
    await scienceFile('demo-vibrations.mol');
    await wait('vibrations identify an imaginary mode','document.querySelector("dialog[open] .vout-status")?.textContent.includes("1 个虚频")');
    await clickText('dialog[open] button','播放模态');
    await screenshot("59-vibrations", "dialog[open]", true);
    await clickText('dialog[open] button','导出振动 DAT');
    await wait('mode export retains its signed frequency','window.fixture.saves.at(-1)?.text.includes("1\t-24.5\t1")');
    await closeScience();
    await scienceFile('chain.bs');
    await wait('band file renders an SVG diagram','!!document.querySelector("dialog[open] img.electronic-preview[src]")');
    await layerSet('PDOS 文件',cp2kPdos);
    await clickText('dialog[open] button','读取 PDOS');
    await wait('PDOS ready to join the band plot',
        'document.querySelector("dialog[open] .vout-status")?.textContent.includes("1 个可绘制")');
    await clickText('dialog[open] button','加入比较');
    await cdp.eval(`(()=>{const node=${layerField('已核对是同一次计算，加入上方 PDOS')};node.checked=true;node.dispatchEvent(new Event("input"));})()`);
    await clickText('dialog[open] button','更新联合图');
    await screenshot("60-joint-bands", "dialog[open]", true);
    await clickText('dialog[open] button','导出能带和 PDOS DAT');
    await wait('joint table reports aligned band and DOS energy',
        'window.fixture.saves.at(-1)?.text.includes("pdos_energy_aligned_eV")');
    await closeScience();
    await scienceFile('demo-COLVAR-1.metadynLog');
    await layerSet('CV 个数','2');
    await layerSet('追加分文件（可多选）',cp2kCv2);
    await clickText('dialog[open] button','读取 COLVAR');
    await wait('multiple CP2K files form a two-dimensional distribution',
        'document.querySelector("dialog[open] .vout-status")?.textContent.includes("2 条样本") && !document.querySelector("dialog[open] canvas[aria-label=集体变量二维采样分布]").hidden');
    await clickText('dialog[open] button','导出二维分布 DAT');
    await screenshot("61-colvar", "dialog[open]", true);
    await wait('COLVAR histogram exports counts','window.fixture.saves.at(-1)?.text.includes("cv_x_bin_center")');
    await layerSet('CV 个数','1');
    assert.equal(await cdp.eval(`(()=>{
        const dialog=document.querySelector('dialog[open]');
        return dialog.querySelector('canvas[aria-label=集体变量二维采样分布]').hidden &&
            [...dialog.querySelectorAll('button')].find(button=>button.textContent==='导出 COLVAR DAT').disabled;
    })()`),true,'changing the COLVAR definition invalidates the old data and disables export');
    await layerSet('CV 个数','2');
    await clickText('dialog[open] button','读取 COLVAR');
    await wait('COLVAR exports return after rereading the updated definition',
        '[...document.querySelectorAll("dialog[open] button")].some(button=>button.textContent==="导出 COLVAR DAT" && !button.disabled)');
    await clickText('dialog[open] summary','原生 MetaD 自由能估算');
    assert.equal(await cdp.eval('Array.from(('+layerField('原生 CP2K HILLS')+').options,n=>n.value).includes('+q(cp2kCv)+')'),false);
    assert.equal(await cdp.eval('Array.from(('+layerField('COLVAR 数据文件')+').options,n=>n.value).includes('+q(cp2kHills)+')'),false);
    await layerSet('原生 CP2K HILLS',cp2kHills);
    await layerSet('偏置温升 DELTA_T（K）','300');
    await cdp.eval(`(()=>{const node=${layerField('已确认历史完整、无截断高斯 / 慢增长 / 外加墙势')};node.checked=true;node.dispatchEvent(new Event("change"));})()`);
    await clickText('dialog[open] button','读取 HILLS 并重建');
    await wait('FES has drawable output','document.querySelector("dialog[open] canvas[aria-label=一维自由能估算]")?.hidden===false');
    await screenshot("62-metad", "dialog[open]", true);
    await clickText('dialog[open] button','导出自由能 DAT');
    await wait('FES DAT includes its convergence diagnostic columns',
        'window.fixture.saves.at(-1)?.text.includes("first_half_relative_fes_eV")');
    const fesRows=async marker=>{
        await wait('native HILLS export includes the selected convention',
            'window.fixture.saves.at(-1)?.text.includes('+q(marker)+')');
        const text=await cdp.eval('window.fixture.saves.at(-1).text');
        assert.match(text,/relative FES = max\(hill sum\) - hill sum/);
        assert.match(text,/bias_eV\thills_within_2sigma\tnative_hill_sum_eV/);
        const rows=text.trim().split(/\r?\n/).filter(row=>/^\d/.test(row)).map(row=>row.split('\t').map(Number));
        assert.equal(rows.length,80);
        assert.ok(rows.every(row=>row.length===6 && row.every(Number.isFinite)));
        return rows;
    };
    const wtRows=await fesRows('T_K=300 DELTA_T_K=300');
    assert.ok(Math.abs(wtRows[0][5]-(.002+.0015*Math.exp(-.5))*27.211386245988)<1e-10);
    assert.ok(wtRows.every(r=>r[3]===r[5]/2));
    const fesExportDisabled=()=>cdp.eval('[...document.querySelectorAll("dialog[open] button")].find(n=>n.textContent==="导出自由能 DAT").disabled');
    await cdp.eval('('+layerField('偏置温升 DELTA_T（K）')+').dispatchEvent(new Event("input"))');
    assert.equal(await fesExportDisabled(),true,'editing temperature invalidates the output before blur');
    await layerSet('采样方法','wt-gamma');
    assert.equal(await cdp.eval('('+layerField('偏置温升 DELTA_T（K）')+').disabled'),true);
    assert.equal(await cdp.eval('('+layerField('偏置因子 WTGAMMA')+').disabled'),false);
    await layerSet('偏置因子 WTGAMMA','1');
    await clickText('dialog[open] button','读取 HILLS 并重建');
    await wait('gamma must exceed one','document.querySelector("dialog[open]").textContent.includes("WTGAMMA 须大于 1")');
    assert.equal(await fesExportDisabled(),true);
    const readAndExportFes=async marker=>{
        await clickText('dialog[open] button','读取 HILLS 并重建');
        await wait('the estimate can be exported again','[...document.querySelectorAll("dialog[open] button")].some(n=>n.textContent==="导出自由能 DAT" && !n.disabled)');
        await clickText('dialog[open] button','导出自由能 DAT');
        return fesRows(marker);
    };
    await layerSet('偏置因子 WTGAMMA','3');
    const gammaRows=await readAndExportFes('WTGAMMA=3');
    assert.ok(gammaRows.every((r,i)=>r[1]===wtRows[i][1] && r[2]===wtRows[i][2] && r[3]===r[5]/1.5));
    await layerSet('采样方法','standard');
    assert.equal(await cdp.eval('('+layerField('偏置因子 WTGAMMA')+').disabled'),true);
    const standardRows=await readAndExportFes('bias = hill sum / 1\n');
    assert.ok(standardRows.every((r,i)=>r[1]===wtRows[i][1] && r[3]===r[5]));
    assert.equal(await cdp.eval('('+layerField('偏置因子 WTGAMMA')+').getClientRects().length'),0);
    assert.equal(await cdp.eval('('+layerField('体系温度（K）')+').getClientRects().length'),0);
    await cdp.eval("window.rdtLocale.setLanguage('en')");
    await wait('English MetaD names native HILLS and keeps the bias interpretation',
        'document.querySelector("dialog[open]").textContent.includes("Bias = hill sum") && document.querySelector("dialog[open]").textContent.includes("Native CP2K HILLS")');
    await cdp.eval("window.rdtLocale.setLanguage('zh-CN')");
    await wait('MetaD switches back without dropping the result',
        'document.querySelector("dialog[open]").textContent.includes("高斯和 ÷ 1")');
    await closeScience();
    await openCp2kMenu('event-trace.extxyz');await click('#previewFile');
    await wait('event trajectory is available in the workbench','!!document.querySelector(".swb-frame-label")');
    await cdp.eval(`(()=>{const title=[...document.querySelectorAll(".swb summary")].find(node=>node.textContent==="轨迹事件与局部几何");
        title.parentElement.open=true;title.closest(".swb-tool-group").open=true;})()`);
    await set('原子 ID（按顺序）','1 2');
    await button('分析轨迹');
    await wait('sustained contact loss appears on the workbench trajectory',
        '[...document.querySelectorAll(".swb select option")].some(node=>node.textContent.includes("退出接触 · 第 3 帧"))');
    await screenshot('77-events', null, true);
    await button('导出事件和曲线 DAT');
    await wait('event and curve table exported','window.fixture.saves.at(-1)?.name.endsWith("-trajectory-events.dat")');
    await button('定位事件帧');
    await wait('event seeks the original frame','document.querySelector(".swb-frame-label")?.textContent.includes("第 3 / 4 帧")');
    await button('关闭工作台');
    console.log('PASS: CUBE mesh/slice, vibration playback, NEB to vibration, joined bands/PDOS, native MetaD and workbench events');
    await openCp2kMenu('hydrogen-trace.extxyz');await click('#previewFile');
    await wait('hydrogen-bond trajectory is indexed','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 2 帧")');
    const openWorkCard=title=>cdp.eval(`(()=>{const summary=[...document.querySelectorAll(".swb summary")].find(node=>node.textContent===${q(title)});
        for (let node=summary?.parentElement;node?.closest(".swb");node=node.parentElement) if (node.matches("details")) node.open=true;})()`);
    const checkWorkField=(label,checked=true)=>cdp.eval(`(()=>{const node=${field(label)};node.checked=${checked};
        node.dispatchEvent(new Event("input",{bubbles:true}));node.dispatchEvent(new Event("change",{bubbles:true}));})()`);
    const workbenchHas=text=>`document.querySelector(".swb").textContent.includes(${q(text)})`;
    const savedDat=suffix=>`window.fixture.saves.at(-1)?.name.endsWith(${q(suffix+'.dat')})`;
    await openWorkCard('氢键分析');
    await wait('geometric hydrogen bond appears in current frame',workbenchHas('1 条几何氢键'));
    const beforeHbond=await canvasImage();
    await checkWorkField('显示氢键虚线');
    assert.notEqual(await canvasImage(),beforeHbond,'hydrogen-bond display changes canvas pixels');
    if (screenshotDir) await clickText('.swb [role=tab]','分析');
    await screenshot('09-hydrogen');
    await button('导出当前帧氢键 DAT');
    await wait('hydrogen geometry DAT is saved',savedDat('hydrogen-bonds'));
    await openWorkCard('轨迹占据率与氢键数');
    await button('统计轨迹氢键');
    await wait('hydrogen-bond occupancy is visible',workbenchHas('50%'));
    await button('导出轨迹氢键 DAT');
    await wait('trajectory occupancy DAT is saved',savedDat('hydrogen-bond-trajectory'));
    await openWorkCard('原子电荷');
    await set('电荷文件 CHG / PQR（远程）','charges.chg');
    await button('读取并匹配电荷');
    await wait('remote .chg is matched to the current structure',workbenchHas('已按元素、坐标和原子顺序匹配电荷'));
    await button('导出电荷 DAT');
    await wait('remote charge DAT is saved',savedDat('atomic-charges'));
    await set('电荷文件 CHG / PQR（远程）','reordered.pqr');
    await button('读取并匹配电荷');
    await wait('PQR rows with different indices are remapped by geometry',workbenchHas('已按元素和坐标重新匹配电荷'));
    await button('导出电荷 DAT');
    await wait('charge DAT retains both source index and structure ID',
        'window.fixture.saves.at(-1)?.text.includes("1\t3\t30\tO\t2.9\t0\t0\t-0.05")');
    await openWorkCard('QTAIM 临界点与拓扑路径');
    await set('临界点 CPprop / CPs / 日志（远程）','CPprop.txt');
    const beforePoints=await canvasImage();
    await button('读取临界点与路径');
    await wait('QTAIM marks detected bond CP',workbenchHas('4 个临界点 · 当前类型 1'));
    assert.notEqual(await canvasImage(),beforePoints,'the bond critical point is visible on the canvas');
    await set('临界点类型','NCP');
    assert.notEqual(await canvasImage(),beforePoints,'the nuclear critical point rings remain visible around atoms');
    await screenshot('78-multiwfn-topology', null, true);
    await button('导出拓扑 DAT');
    await wait('topology DAT is saved',savedDat('topology'));
    await openWorkCard('键级');
    await set('键级列表或 bndmat.txt（远程）','bndmat.txt');
    await checkWorkField('确认与当前结构的原子顺序一致');
    const beforeOrders=await canvasImage();
    await button('读取键级');
    await wait('two signed atomic bond orders are visible',workbenchHas('2 条符合显示阈值'));
    assert.notEqual(await canvasImage(),beforeOrders,'bond-order styles paint over matching inferred bonds');
    await checkWorkField('显示键级连线',false);
    assert.equal(await canvasImage(),beforeOrders,'turning off bond-order styles restores prior bond paint');
    await checkWorkField('显示键级连线');
    await button('导出键级 DAT');
    await wait('signed bond order DAT is saved',savedDat('bond-order'));
    await openWorkCard('弱相互作用 NCI / IGM / IGMH');
    await set('RDG 或 δg 等值面 CUBE（远程）','func1.cub');
    await set('sign(λ₂)ρ 着色 CUBE（远程）','func2.cub');
    f.deferRead(root+'/func2.cub');
    try {
        await button('读取弱相互作用网格');
        await wait('weak interaction read shows a cancelable in-progress state',workbenchHas('正在读取等值面网格'));
        await button('取消读取网格');
        await wait('weak interaction canceled promptly',workbenchHas('已取消弱相互作用网格读取'));
    } finally {f.releaseRead();}
    await button('读取弱相互作用网格');
    await wait('weak-interaction mesh and scatter are calculated',workbenchHas('网格步距 1 · 8 / 8 个散点'));
    await wait('known reversed NCI input names are corrected',workbenchHas('已按文件名纠正等值面与着色文件的顺序'));
    await screenshot('10-multiwfn','.swb-interaction-plot');
    await button('导出弱相互作用 DAT');
    await wait('weak interaction scatter DAT is saved',savedDat('weak-interactions'));
    await button('导出散点图 PNG');
    await wait('weak interaction scatter PNG is saved','window.fixture.images.at(-1)?.name.endsWith("-weak-interactions.png")');
    assert.equal(await cdp.eval('window.fixture.images.at(-1).width'),1050,'PNG export independent from inspector width');
    await set('等值面阈值',2);
    await wait('changed settings are noted',workbenchHas('参数已修改'));
    await button('更新等值面和散点图');
    await wait('empty threshold displays the grid range',workbenchHas('当前阈值无等值面 · 文件范围 0 至 1'));
    await button('关闭工作台');
    console.log('PASS: hydrogen-bond occupancy, reordered charge PQR, QTAIM markers, signed bond orders, cancellable CUBE imports and correct DAT/PNG');
    await openCp2kMenu('pdb-simulation.log');await click('#cp2kFile');
    await wait('CP2K PDB case shows a primary MD record','document.querySelector(".cp2k-output .vout-reading")?.textContent.includes("步 1")');
    await cp2kButton('读取日志列出的文件');
    await wait('CP2K 9.1 advertised XYZ name resolves to the available same-stem PDB',
        'document.querySelector(".cp2k-output .vout-status")?.textContent.includes("已读取 pdb-test-pos-1.pdb")');
    await clickText('.cp2k-output summary','当前步 · 三维结构');
    await wait('PDB coordinates and embedded crystal appear for the selected observation',
        'document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes("步 1 · PDB") && '+
        '!document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes("没有匹配的晶胞")');
    await screenshot("63-pdb-link", ".cp2k-frame-inspector", true);
    const scrubCp2k=ordinal=>cdp.eval(`(()=>{const node=${cp2kField('定位数据记录')};node.value=String(${ordinal});
        node.dispatchEvent(new Event("input"));})()`);
    await scrubCp2k(1);
    await wait('unsaved MD step never takes the next PDB frame',
        'document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes("没有已匹配的完整坐标帧")');
    await scrubCp2k(2);
    await wait('next saved PDB frame is matched by the original step',
        'document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes("步 3 · PDB")');
    await cp2kSet('坐标单位','bohr');
    await checkLinkedInset('.cp2k-output',2,3,'CP2K · 3');
    await cp2kButton('在结构工作台查看此步');
    await wait('PDB workbench seeks the second frame and retains original step 3',
        'document.querySelector(".swb-status")?.textContent.includes("已匹配 CP2K 轨迹步 3") && '+
        'document.querySelector(".swb-frame-label")?.textContent.includes("第 2 / 2 帧")');
    await chooseAtom();
    assert.ok(Math.abs((await xyz())[0]-3*.529177210903)<1e-5,'PDB workbench converts the last matched coordinates using the chosen unit');
    await button('关闭工作台');
    console.log('PASS: CP2K PDB advertised-name resolution, exact step matching, missing-frame guard, and linked workbench');
    await openCp2kMenu('xyz-simulation.log');await click('#cp2kFile');
    await wait('CP2K XYZ case displays its first MD step','document.querySelector(".cp2k-output .vout-reading")?.textContent.includes("步 1")');
    await cp2kButton('读取日志列出的文件');
    await wait('associated XYZ file has been loaded','document.querySelector(".cp2k-output .vout-status")?.textContent.includes("已读取 xyz-test-pos-1.xyz")');
    await clickText('.cp2k-output summary','当前步 · 三维结构');
    await wait('current XYZ step uses its initial cell by default','document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes("使用初始晶胞")');
    await screenshot('07-cp2k-output','.cp2k-frame-inspector',true);
    await scrubCp2k(1);
    await wait('XYZ fallback survives navigating to step two',
        'document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes("步 2") && '+
        'document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes("使用初始晶胞")');
    await cp2kButton('在结构工作台查看此步');
    await wait('linked XYZ workbench uses the initial cell',
        'document.querySelector(".swb-status")?.textContent.includes("已匹配 CP2K 轨迹步 2") && '+
        'document.querySelector(".swb").textContent.includes("当前 XYZ 使用关联计算的初始晶胞")');
    await button('关闭工作台');
    console.log('PASS: CP2K XYZ initial cell is carried from analysis to the structure workbench');
    await openCp2kMenu('xyz-input-cell.log');await click('#cp2kFile');
    await wait('XYZ case without a cell header opens','document.querySelector(".cp2k-output .vout-reading")?.textContent.includes("步 1")');
    await cp2kButton('读取日志列出的文件');
    await wait('associated ordinary XYZ has been loaded','document.querySelector(".cp2k-output .vout-status")?.textContent.includes("已读取 xyz-test-pos-1.xyz")');
    await cp2kSet('CP2K 输入文件','xyz-cell.inp');
    await clickText('.cp2k-output summary','当前步 · 三维结构');
    const cp2kCellStatus=label=>`document.querySelector(".cp2k-frame-inspector .vout-caption")?.textContent.includes(${q(label)})`;
    await wait('an input without a CELL keeps its missing-cell notice',cp2kCellStatus('当前记录没有匹配的晶胞向量'));
    f.files.set(cp2kXyzInput,cp2kCellInput('NVT'));
    await cp2kButton('刷新');
    await wait('refresh reads the initial cell newly added to the same input',cp2kCellStatus('使用初始晶胞'));
    await scrubCp2k(1);
    await wait('the second frame inherits the refreshed cell',cp2kCellStatus('步 2')+' && '+cp2kCellStatus('使用初始晶胞'));
    f.files.set(cp2kXyzInput,cp2kCellInput('NPT_I'));
    await cp2kButton('刷新');
    await wait('refresh respects the updated variable-cell ensemble on the same selected frame',
        cp2kCellStatus('步 2')+' && '+cp2kCellStatus('初始晶胞（仅供参考）'));
    await cp2kButton('关闭分析');
    console.log('PASS: CP2K refresh reloads a completed or changed initial cell from the same input path');
    console.log('PASS: CP2K analysis, linked geometry and atom groups, parameter-tree and source edits, previews and project ZIP');

    if (process.env.RDT_CP2K_ONLY !== '1') {
        await nav('传输'); await click('[data-ttab="structure"]');
        await wait('main task tab shows analysis and export results','document.querySelector("#trBody").textContent.includes("RDF") && document.querySelector("#trBody").textContent.includes("批量结构导出")');
    }
    if (screenshotDir && process.env.RDT_CP2K_ONLY !== '1') {
        await screenshot('64-structure-tasks');
        await click('[data-ttab="active"]');
        await nav('文件');
        await listing();
        await openCp2kMenu('custom-run-note');
        await screenshot('66-file-menu');
        await cdp.eval('closeSheet()');
        const logExample=root+'/relax-example.log',revision=root+'/relax-example-new.log';
        f.files.set(logExample, 'Silicon relaxation\nStep 1: -12.340 eV\nStep 2: -12.412 eV\nStatus: running\n');
        f.files.set(revision, 'Silicon relaxation\nStep 1: -12.340 eV\nStep 2: -12.412 eV\nStep 3: -12.479 eV\nStatus: complete\n');
        await cdp.eval(`loadFile(${q(sid)}, ${q(logExample)})`);
        await wait('text preview opens', '!!document.querySelector("#searchText")');
        await screenshot('72-text-preview');
        await cdp.eval(`compareFiles({server:${q(sid)},path:${q(logExample)}},{server:${q(sid)},path:${q(revision)}})`);
        await wait('text comparison opens','document.querySelector("#sheetTitle")?.textContent.includes("对比")');
        await screenshot('73-text-diff');
        await cdp.eval('closeSheet()');
        await nav('终端');
        await wait('terminal toolbar', '!!document.querySelector("#termConnect")');
        await wait('fixture terminal shows a working directory', 'document.querySelector("#termCwd")?.value === "/fixture"');
        await screenshot('67-terminal');
        await nav('作业');
        await screenshot('68-jobs', '#usageCustom', true);
        await click('#loadJobs');
        await wait('job fixture appears','!!document.querySelector("#jobsResult button")');
        await click('#jobsResult button');
        await wait('details and raw scheduler response','!!document.querySelector("#jobActions button")');
        await screenshot('74-job-details', '#jobActions', true);
        await cdp.eval('closeSheet()');
        await nav('设置');
        await screenshot('69-settings', null, true);
        await cdp.eval(`(() => {const el=document.querySelector('#uiLanguage');el.value='en';el.dispatchEvent(new Event('change'));})()`);
        await wait('English preference changes the settings and navigation in place',
            'document.documentElement.lang==="en" && localStorage.getItem("rdt-language")==="en" && document.querySelector("#sidebar").textContent.includes("Settings")');
        await screenshot('85-language-settings', '#uiLanguage', true);
        await cdp.eval(`document.querySelector('#app').append(Object.assign(document.createElement('pre'),{id:'verbatim-test',textContent:'文件'}))`);
        assert.equal(await cdp.eval('document.querySelector("#verbatim-test").textContent'),'文件','raw file content stays unchanged');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await click('#addSettings');
        await screenshot('70-connection-password');
        await cdp.eval('(() => { const select=document.querySelector("#mode"); select.value="key"; select.dispatchEvent(new Event("change")); })()');
        await screenshot('71-connection-key', '#reminderDays', true);
        await cdp.eval('closeSheet()');
    }
    assert.ok(f.assets.has('structure/worker.mjs') && f.assets.has('structure/workbench.css'));
    assert.deepEqual(cdp.errors, [], 'uncaught renderer exceptions');
    assert.deepEqual(f.unexpected, [], 'no requests outside the fixture contract');
}

async function main() {
    const chromium = process.argv[2] || process.env.RDT_CHROMIUM;
    if (!chromium) throw Error('Usage: node tools/test_structure_live.js <Chromium executable> (or set RDT_CHROMIUM)');
    if (typeof WebSocket !== 'function') throw Error('Node 22+ is required for WebSocket');
    const executable = path.resolve(chromium);
    await fs.access(executable);
    const profile = await fs.mkdtemp(path.join(process.env.RDT_CHROMIUM_PROFILE_PARENT || os.tmpdir(), 'rdt-structure-'));
    const f = fixture();
    let child, cdp, browserFailure, exit;
    try {
        await new Promise((resolve, reject) => {
            f.server.once('error', reject);
            f.server.listen(0, '127.0.0.1', resolve);
        });
        const origin = 'http://127.0.0.1:' + f.server.address().port;
        child = spawn(executable, ['--headless', '--disable-gpu', '--window-size=1200,900',
            '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
            '--disable-component-update', '--disable-breakpad', '--disable-crash-reporter',
            ...(process.env.RDT_CHROMIUM_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
            '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=<-loopback>;127.0.0.1:' + f.server.address().port,
            '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
            '--user-data-dir=' + profile, 'about:blank'], { stdio: process.env.RDT_CHROMIUM_VERBOSE ? 'inherit' : 'ignore', windowsHide: true });
        exit = new Promise(resolve => {
            child.once('error', err => { browserFailure = err; resolve(); });
            child.once('exit', code => { browserFailure = Error('Chromium exited (' + code + ')'); resolve(); });
        });
        const port = await until('isolated DevTools port', async () => {
            if (browserFailure) throw browserFailure;
            try { return Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
            catch (err) { if (!['ENOENT','EBUSY'].includes(err.code)) throw err; }
        });
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })).json();
        const tab = targets.find(t => t.type === 'page' && t.url === 'about:blank');
        assert.ok(tab, 'only attach to the tab started in our test profile');
        cdp = await devtools(tab.webSocketDebuggerUrl);
        await cdp.send('Runtime.enable');
        await cdp.send('Page.enable');
        if (process.env.RDT_GUIDE_READER_ONLY === '1') {
            return await require('./guide-reader/live.cjs')(cdp, until);
        }
        // Headless Edge can change activeElement without firing focus in a background tab.
        // Only these isolated lesson runs require a foreground document; leave blur tests untouched.
        const keyboardLesson = process.env.RDT_WB08_VASP_ONLY === '1' || process.env.RDT_LAMMPS_TASK_PICKER_ONLY === '1' || process.env.RDT_POTENTIAL_TASK_PICKER_ONLY === '1' ||
            process.env.RDT_CP2K_TASK_PICKER_ONLY === '1' || process.env.RDT_VASP_TASK_PICKER_ONLY === '1' ||
            process.env.RDT_ENERGY_ONLY === '1' || process.env.RDT_CP2K_RESEARCH_ONLY === '1' || process.env.RDT_CP2K_LAB_ONLY === '1' || process.env.RDT_CP2K_LESSONS_ONLY === '1' ||
            (process.env.RDT_PHASE3_ONLY === '1' && ['lg', 'lg-flow', 'vg-guide'].includes(process.env.RDT_FLOWS_ONLY));
        if (process.platform === 'win32' && keyboardLesson)
            await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
            const fixture = window.fixture = { saves: [], images: [], batches:[], activeWorkers: 0, abortedReads: 0 };
            let desktopBatch;
            const confirmOriginal = window.confirm;
            window.confirm = text => text.includes('跳过同名文件') ? true : confirmOriginal(text);
            fixture.archives=[];
            fixture.wslChecks=[];
            window.rdtNative = { async setUiScale(percent) {fixture.uiScale=percent;return true;}, async checkCp2kWsl(payload) {
                fixture.wslChecks.push(payload);
                if (payload.directory==='/fixture/missing folder') return {error:'WSL 无法进入指定的 Linux 工作目录。'};
                return {text:'CP2K version 9.1\\nSUCCESS, the input could be parsed correctly.\\nRDT_CP2K_EXIT=0\\n'};
            }, async saveCp2kArchive(name,bytes) {
                fixture.archives.push({name,text:new TextDecoder().decode(bytes)}); return {path:'/fixture-local/'+name};
            }, async saveStructure(name, text) {
                if(fixture.cancelNextStructure){fixture.cancelNextStructure=false;return {cancelled:true};}
                fixture.saves.push({ name, text }); return { path: '/fixture-local/' + name };
            }, async beginStructureBatch(names) {
                desktopBatch = {names,files:[]}; return {directory:'C:/fixture-local',conflicts:[]};
            }, async writeStructureBatchFile(file) {
                if (!desktopBatch.names.includes(file.name)) throw Error('Unexpected batch file');
                desktopBatch.files.push(file); return {path:'/fixture-local/'+file.name};
            }, async endStructureBatch() {
                fixture.batches.push(desktopBatch.files); desktopBatch = undefined;
            }, async saveStructureImage(name, format, bytes) {
                let width,height,channels,alpha,pixel,foregroundPixels;
                if (format === 'png') {
                    const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
                    width = image.width; height = image.height;
                    const sample = new OffscreenCanvas(1,1).getContext('2d');
                    sample.drawImage(image,0,0); pixel = Array.from(sample.getImageData(0,0,1,1).data);
                    if (fixture.sampleImageColor) {
                        const [red,green,blue]=fixture.sampleImageColor;
                        const full=new OffscreenCanvas(width,height).getContext('2d');
                        full.drawImage(image,0,0);
                        const data=full.getImageData(0,0,width,height).data;
                        foregroundPixels=0;
                        for (let i=0;i<data.length;i+=4)
                            if (data[i]===red && data[i+1]===green && data[i+2]===blue && data[i+3]===255) foregroundPixels++;
                    }
                    image.close();
                } else {
                    const dv = new DataView(bytes), tags = new Map();
                    if (dv.getUint32(0,true) !== 0x002a4949) throw Error('Bad TIFF signature');
                    const start = dv.getUint32(4,true);
                    for (let i = 0; i < dv.getUint16(start,true); i++) {
                        const at = start + 2 + i*12;
                        tags.set(dv.getUint16(at,true),dv.getUint32(at+8,true));
                    }
                    width = tags.get(256); height = tags.get(257); channels = tags.get(277); alpha = tags.get(338);
                    if (tags.get(279) !== width * height * channels) throw Error('Bad TIFF byte count');
                    pixel = Array.from(new Uint8Array(bytes,tags.get(273),channels));
                }
                fixture.images.push({name,format,width,height,channels,alpha,pixel,foregroundPixels});
                return {path:'/fixture-local/' + name};
            } };
            // Keep Chromium's real parser workers; observe lifetime rather than replacing the worker.
            window.Worker = class extends Worker {
                constructor(url, options) {
                    super(url, options);
                    this.fixtureTracked = new URL(url, location.href).pathname === '/structure/worker.mjs';
                    if (this.fixtureTracked) fixture.activeWorkers++;
                }
                terminate() {
                    if (this.fixtureTracked) { fixture.activeWorkers--; this.fixtureTracked = false; }
                    return super.terminate();
                }
            };
            const fetchActual = window.fetch;
            window.fetch = async (url, options) => {
                try { return await fetchActual(url, options); }
                catch (error) {
                    if (url === '/rpc' && JSON.parse(options?.body || '{}').action === 'structureStat' && options.signal?.aborted) fixture.abortedReads++;
                    throw error;
                }
            };
        })()` });
        await cdp.send('Page.navigate', { url: origin + '/' });
        try { await exercise(cdp, f); }
        catch (error) {
            console.error('Fixture diagnostics:', { recentCalls: f.calls.slice(-12), unexpected: f.unexpected, errors: cdp.errors });
            const status = await cdp.eval('document.querySelector(".swb-status, #structureStatus")?.textContent').catch(() => null);
            if (status) console.error('Workbench status:', status);
            const projectStatus=await cdp.eval('document.querySelector(".cp2k-project-editor[open] .cp2k-builder-status")?.textContent').catch(()=>null);
            if (projectStatus) console.error('CP2K project status:',projectStatus);
            const vasp = await cdp.eval('document.querySelector(".vout")?.innerText.slice(0,1250) || document.querySelector("#app")?.innerText.slice(0,400)').catch(() => null);
            if (vasp) console.error('Current page:', vasp);
            const compare = await cdp.eval('document.querySelector(".swb-compare-dialog[open]")?.textContent').catch(() => null);
            if (compare) console.error('Comparison status:', compare.slice(0,350));
            throw error;
        }
    } finally {
        f.releaseRead();
        if (cdp) {
            try { await cdp.send('Browser.close'); } catch {} // Browser may cut off its reply while closing.
            cdp.close();
        }
        if (child && !browserFailure) {
            const closed = await Promise.race([exit.then(() => true), delay(2000, false, { ref: false })]);
            if (!closed) {
                child.kill();
                await Promise.race([exit, delay(2000, undefined, { ref: false })]);
            }
        }
        for (const res of f.sse) res.end();
        f.server.closeAllConnections();
        await new Promise(resolve => f.server.close(resolve));
        // On Windows Crashpad may hold the last profile handle after Edge exits.
        await fs.rm(profile, { recursive: true, force: true, maxRetries: process.platform==='win32'?16:8, retryDelay: 100 });
    }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
