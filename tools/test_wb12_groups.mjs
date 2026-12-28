import test from 'node:test';
import assert from 'node:assert/strict';
import {featureGroups,featureEntryId,featureAccess,FEATURE_FAVORITES_KEY,FEATURE_VIEWS_KEY,
    sanitizeFeatureFavorites,sanitizeFeatureViews,searchFeatures} from '../web/interface/feature-catalog.mjs';
import {inputCapabilities,inputTaskGroupFor} from '../web/interface/input-capabilities.mjs';
import {buildWorkspaceToolGroups,selectWorkspaceToolGroup} from '../web/interface/workspace-tool-groups.mjs';

// Exact historical directory order, route targets and capability metadata from
// the accepted WB-11 baseline. Not generated from the directory under test.
const baselineMatrix=[
    "overview~home local~local new-structure~newStructure cod-import~cod structure~structureHub output-checks~outputChecks wb11-result-audit~wb11ResultAudit wb11-case-batch~wb11CaseBatch results-tools~resultsHub inputs-tools~inputsHub plots-tools~plotsHub feature-favorites~catalogFavorites feature-filters~catalogFilters feature-comparison~catalogCompare feature-views~catalogViews folder~folder add-server~addServer remote~files job-array~jobs queue~jobs terminal~terminal",
    "recipes~structure water~structure preflight~structure surface~structure adsorption~structure interface~structure defects~structure doping~structure atoms~structure atom-coordination~structure symmetry~structure measure~structure appearance~structure potential-jobs~structure recovery~structure export~structure",
    "stitch~stitch compare~trajectory displacement~trajectory paths~trajectory events~trajectory network~trajectory rdf~trajectory hbond~trajectory solvent-shell~trajectory msd~trajectory strain~trajectory per-atom~trajectory md-checks~file",
    "cp2k-input~structure vasp-input~structure lammps-input~structure input-task-wizard~inputsHub~1~null input-package-contents~inputsHub~2~null input-parameter-recipe~inputsHub~3~null cp2k-electric-multipoles~structure~4~cp2k-input cp2k-wavefunction-molden~structure~5~cp2k-input cp2k-gapw-all-electron~structure~6~cp2k-input cp2k-sccs-solvent~structure~7~cp2k-input cp2k-asymmetric-slab-dipole~structure~8~cp2k-input cp2k-dimer~structure~9~cp2k-input cp2k-tddfpt~structure~10~cp2k-input cp2k-counterpoise~structure~11~cp2k-input cp2k-atom-group-ldos~structure~12~cp2k-input cp2k-kmesh-total-dos~structure~13~cp2k-input vasp-kmesh-shift~structure~14~vasp-input vasp-fixed-total-spin~structure~15~vasp-input vasp-native-kspacing~structure~16~vasp-input vasp-explicit-weighted-k~structure~17~vasp-input vasp-noncollinear-soc~structure~18~vasp-input vasp-hse06-ground-state~structure~19~vasp-input vasp-berry-pair~structure~20~vasp-input vasp-langevin-npt~structure~21~vasp-input vasp-strain-series~structure~22~vasp-input lammps-cell-minimization~structure~23~lammps-input lammps-axial-density~structure~24~lammps-input lammps-shake-bonds~structure~25~lammps-input lammps-pppm-slab~structure~26~lammps-input lammps-nvt-nve-stages~structure~27~lammps-input lammps-atomic-virial-stress~structure~28~lammps-input lammps-heat-correlation~structure~29~lammps-input lammps-adaptive-timestep~structure~30~lammps-input neb~neb thermal~thermal batch~structure batch-results~folder summary~folder phase~folder timeline~folder restart~folder reaction-free-energy~reaction adsorption-energy~folder handoff~folder",
    "vasp-output~folder cp2k-ldos-review~file vasp-spin-output-check~file vasp-strain-results~file lammps-stage-audit~file lammps-heat-audit~file cp2k-output~folder lammps-output~folder bands~folder kpath~folder vaspkit~folder density~file multiwfn-offline-practice~multiwfnExamples multiwfn~structure elastic~folder work-function~folder cohp~folder powder-xrd~structure phonon-movie~folder phonon~folder qha~folder",
    "plots~file panels~file slice~structure image~structure movie~trajectory",
    "transfer~transfers sync~files editor~files progress~job safe-restart~job walltime-risk~job handoff-audit~handoffAudit artifact-handoff~artifactHandoff usage~jobs",
    "program-identity~about about~about language~settings alerts~settings backup~settings"
];
const baselineCategories=['start','model','trajectory','runs','results','publish','remote-tools','preferences'];
const mainIds=['all','structure','inputs','results','visuals','jobs','help','other'];
const rows=featureGroups.flatMap(g=>g.items);
const ids=values=>values.map(r=>r.id);
const get=(m,id)=>m.groups.find(g=>g.id===id);
const subdivisions=g=>g.subgroups.map(s=>[s.id,s.count]);
const ready={nativePicker:true,nativeCod:true,remoteConfigured:true,remoteSelected:true};
const setup={nativePicker:false,nativeCod:false,remoteConfigured:false,remoteSelected:false};
const reportRow=r=>r.id+'~'+r.target+(r.capability?'~'+r.capability.number+'~'+r.capability.entryId:'');

test('published workspace routes match the current feature list and preserve input capability bindings',()=>{
    assert.deepEqual(featureGroups.map(g=>g.id),baselineCategories);
    assert.deepEqual(featureGroups.map(g=>g.items.filter(row=>row.id!=="energy-calculator"&&row.id!=="potential-results"&&!row.id.startsWith("cp2k-lab-")).map(reportRow).join(' ')),baselineMatrix);
    assert.deepEqual(rows.filter(row=>row.id.startsWith('cp2k-lab-')).map(reportRow),
        Array.from({length:55},(_,i)=>'cp2k-lab-'+String(i+1).padStart(2,'0')+'~structure~'+(31+i)+'~cp2k-input'));
    assert.deepEqual(rows.filter(row=>row.id==='energy-calculator').map(reportRow),['energy-calculator~structure']);
    assert.deepEqual(rows.filter(row=>row.id==='potential-results').map(reportRow),['potential-results~structure']);
    assert.ok(searchFeatures('MatterSim').flatMap(g=>g.items).some(r=>r.id==='energy-calculator'));
    assert.equal(new Set(ids(rows)).size,191);
    assert.equal(rows.filter(r=>r.capability).length,85);
    assert.deepEqual(inputCapabilities.map(r=>r.number),Array.from({length:85},(_,i)=>i+1));
    const m=buildWorkspaceToolGroups(rows);
    assert.deepEqual(ids(get(m,'all').rows),ids(rows));
    for(const projected of m.groups.flatMap(g=>g.rows)){
        const original=rows.find(r=>r.id===projected.id);
        assert.strictEqual(projected,original,'retain catalog object: '+projected.id);
        assert.equal(featureEntryId(projected),featureEntryId(original));
        for(const flags of [ready,setup]) for(const available of [true,false])
            assert.deepEqual(featureAccess(projected,flags,available),featureAccess(original,flags,available),projected.id);
    }
});

test('fixed bilingual hierarchy and primary/subgroup partitions are exact and have no gaps or duplicates',()=>{
    const m=buildWorkspaceToolGroups(rows);
    assert.deepEqual(m.groups.map(g=>g.id),mainIds);
    assert.deepEqual(m.groups.map(g=>g.count),[191,31,91,35,10,13,11,0]);
    assert.deepEqual(m.groups.map(g=>subdivisions(g)),[
        [['all',191]],
        [['all',31],['build',11],['edit',7],['motion',13]],
        [['all',91],['optimization',9],['electronic',26],['dynamics',12],['specialty',18],['shared',26]],
        [['all',35],['review',10],['engines',8],['electronic',7],['materials',10]],
        [['all',10],['plot',3],['export',4],['handoff',3]],
        [['all',13],['connect',4],['files',3],['schedule',6]],
        [['all',11],['navigation',6],['settings',5]],[['all',0]]
    ]);
    assert.equal(m.total,191);
    assert.deepEqual(ids(m.groups.slice(1).flatMap(g=>g.rows)).sort(),ids(rows).sort());
    for(const g of m.groups){
        assert.strictEqual(g.subgroups[0].rows,g.rows);
        if(g.subgroups.length>1)assert.deepEqual(ids(g.subgroups.slice(1).flatMap(s=>s.rows)).sort(),ids(g.rows).sort());
        for(const entry of [g,...g.subgroups]){
            assert.ok(Object.isFrozen(entry)&&Object.isFrozen(entry.rows));
            assert.equal(entry.title.length,2);
            assert.ok(entry.title.every(s=>s.trim()&&!s.includes('\ufffd')));
            assert.equal(entry.count,entry.rows.length);
        }
    }
    assert.deepEqual(ids(selectWorkspaceToolGroup(m,{group:'results',subgroup:'engines'}).rows),
        ['vasp-output','cp2k-ldos-review','vasp-spin-output-check','vasp-strain-results','lammps-stage-audit','lammps-heat-audit','cp2k-output','lammps-output']);
    assert.deepEqual(ids(selectWorkspaceToolGroup(m,{group:'structure',subgroup:'motion'}).rows).slice(1,5),['compare','displacement','paths','events']);
    const jobs=selectWorkspaceToolGroup(m,{group:'results',subgroup:'review'}).rows.filter(r=>r.id==='potential-jobs');
    assert.deepEqual(jobs.map(r=>[r.target,r.potentialPage]),[['structure','jobs']]);
    assert.ok(ids(selectWorkspaceToolGroup(m,{group:'results',subgroup:'electronic'}).rows).includes('multiwfn-offline-practice'));
    assert.ok(ids(selectWorkspaceToolGroup(m,{group:'help',subgroup:'settings'}).rows).includes('program-identity'));
    assert.ok(ids(selectWorkspaceToolGroup(m,{group:'visuals',subgroup:'handoff'}).rows).includes('artifact-handoff'));
});

test('both input axes expose all 85 exact capabilities and the six auxiliary entries once',()=>{
    const auxiliary=['inputs-tools','cp2k-input','vasp-input','lammps-input','neb','batch'];
    const expected=[...ids(inputCapabilities),...auxiliary].sort();
    const legacyCapabilities=new Map(inputCapabilities.map(c=>[c.id,c]));
    for(const axis of ['task','engine']){
        const model=buildWorkspaceToolGroups(rows,{inputAxis:axis}),inputs=get(model,'inputs');
        assert.equal(model.inputAxis,axis);
        assert.deepEqual(ids(inputs.rows).sort(),expected);
        assert.equal(inputs.rows.filter(r=>r.capability).length,85);
        const bins=inputs.subgroups.slice(1);
        assert.deepEqual(ids(bins.flatMap(s=>s.rows)).sort(),expected);
        for(const bin of bins)for(const row of bin.rows){
            const c=legacyCapabilities.get(row.id);
            if(!c)continue;
            assert.strictEqual(row.capability,c);
            if(axis==='task')assert.equal(inputTaskGroupFor(c.number),bin.id);
            else assert.equal(c.entryId?.replace(/-input$/,'')??'shared',bin.id);
        }
        if(axis==='engine')assert.deepEqual(subdivisions(inputs),
            [['all',91],['cp2k',66],['vasp',11],['lammps',9],['shared',5]]);
    }
});

test('stale IDs and switching axes only reset the invalid level, while empty filtered groups remain addressable',()=>{
    const task=buildWorkspaceToolGroups(rows),engine=buildWorkspaceToolGroups(rows,{inputAxis:'engine'});
    assert.deepEqual(selectWorkspaceToolGroup(task,{group:'removed',subgroup:'review'}),
        {group:'all',subgroup:'all',rows:get(task,'all').rows,count:191});
    assert.deepEqual(selectWorkspaceToolGroup(engine,{group:'inputs',subgroup:'optimization'}),
        {group:'inputs',subgroup:'all',rows:get(engine,'inputs').rows,count:91});
    assert.equal(selectWorkspaceToolGroup(engine,{group:'inputs',subgroup:'lammps'}).count,9);
    assert.equal(buildWorkspaceToolGroups(rows,{inputAxis:'removed'}).inputAxis,'task');
    const empty=buildWorkspaceToolGroups([]);
    assert.deepEqual(selectWorkspaceToolGroup(empty,{group:'results',subgroup:'engines'}),
        {group:'results',subgroup:'engines',rows:[],count:0});
    assert.deepEqual(selectWorkspaceToolGroup(null),{group:'all',subgroup:'all',rows:[],count:0});
});

test('unknown or changed metadata are retained in Other and All, without consulting labels or file data',()=>{
    const normal=rows.find(r=>r.id==='cp2k-electric-multipoles');
    const changed={...normal,capability:{...normal.capability,entryId:'vasp-input'}};
    const untouched={id:'future-feature',
        get title(){throw Error('classification must not read the label');},
        get path(){throw Error('classification must not read a file path');},
        get action(){throw Error('classification must not read a callback');}};
    const m=buildWorkspaceToolGroups([untouched,changed,normal,null,{},untouched]);
    assert.equal(m.total,2);
    assert.deepEqual(get(m,'other').rows,[untouched,changed]);
    assert.strictEqual(get(m,'all').rows[1],changed);
    assert.equal(get(m,'inputs').count,0);
});

test('projection uses only provided filtered rows and does not change legacy named views or favorites',()=>{
    const views=[{name:'原有算例','category':'runs',route:'folder',access:'ready',favoritesOnly:true},
        {name:'Plot','category':'publish',route:'all',access:'all',favoritesOnly:false}];
    const favorites=['cp2k-input','wb11-case-batch','remote','plot'];
    const n=searchFeatures('CP2K').flatMap(g=>g.items);
    const selected=n.filter(r=>favorites.includes(r.id)).reverse();
    const m=buildWorkspaceToolGroups(selected);
    assert.strictEqual(get(m,'all').rows[0],selected[0]);
    assert.deepEqual(ids(get(m,'all').rows),ids(selected));
    assert.equal(m.total,selected.length);
    assert.deepEqual(sanitizeFeatureFavorites(favorites),favorites.slice(0,3));
    assert.deepEqual(sanitizeFeatureViews(views),views);
    // There are deliberately no entries in the old persisted schema for the
    // presentation-only group, subdivision or input axis.
    assert.deepEqual(sanitizeFeatureViews([{...views[0],category:'inputs'}]),[]);
    assert.equal(FEATURE_FAVORITES_KEY,'rdt.feature-favorites.v1');
    assert.equal(FEATURE_VIEWS_KEY,'rdt.feature-views.v1');
});
