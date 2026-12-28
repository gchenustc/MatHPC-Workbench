// Local presentation taxonomy for the existing feature directory. Do not put
// availability, launch actions, favorites, storage or data reads in this layer.
// A projection carries the original catalog objects, which matter for identity
// checks in the feature router and for restoring existing IDs.
import {inputCapabilities,inputTaskGroups,inputTaskGroupFor} from './input-capabilities.mjs';

const title=(zh,en)=>Object.freeze([zh,en]);
const labels={
    all:title('全部','All'),
    structure:title('结构与轨迹','Structures and trajectories'),
    inputs:title('计算输入','Calculation inputs'),
    results:title('结果核对','Result checks'),
    visuals:title('绘图与导出','Plotting and export'),
    jobs:title('作业与远程','Jobs and remote'),
    help:title('设置与帮助','Settings and help'),
    other:title('其它','Other')
};
const sub=(id,zh,en,ids='')=>Object.freeze({
    id,title:title(zh,en),ids:Object.freeze(ids ? ids.split(' ') : [])
});
const group=(id,subgroups=[])=>Object.freeze({id,title:labels[id],subgroups:Object.freeze(subgroups)});
const structures=[
    sub('build','新建与建模','Build and model','new-structure cod-import structure recipes water preflight surface adsorption interface defects doping'),
    sub('edit','原子与编辑','Atoms and editing','atoms atom-coordination symmetry measure appearance energy-calculator recovery'),
    sub('motion','轨迹与动力学','Trajectories and dynamics','stitch compare displacement paths events network rdf hbond solvent-shell msd strain per-atom md-checks')
];
const results=[
    sub('review','算例与核对','Cases and verification','results-tools potential-results potential-jobs output-checks wb11-result-audit wb11-case-batch batch-results summary timeline restart'),
    sub('engines','引擎输出','Engine outputs','vasp-output cp2k-output lammps-output cp2k-ldos-review vasp-spin-output-check vasp-strain-results lammps-stage-audit lammps-heat-audit'),
    sub('electronic','电子结构与示例','Electronic structure and examples','bands kpath vaspkit density multiwfn multiwfn-offline-practice work-function'),
    sub('materials','材料性质与谱','Materials properties and spectra','elastic cohp powder-xrd phonon-movie phonon qha phase thermal reaction-free-energy adsorption-energy')
];
const visuals=[
    sub('plot','图表与组图','Plots and figures','plots-tools plots panels'),
    sub('export','结构与画面导出','Structures and image export','export slice image movie'),
    sub('handoff','交接与归档','Handoff and archives','handoff handoff-audit artifact-handoff')
];
const jobs=[
    sub('connect','连接与目录','Connections and directories','folder add-server remote terminal'),
    sub('files','文件与传输','Files and transfers','transfer sync editor'),
    sub('schedule','作业与监控','Jobs and monitoring','queue job-array progress safe-restart walltime-risk usage')
];
const help=[
    sub('navigation','导航与收藏','Navigation and favorites','overview local feature-favorites feature-filters feature-comparison feature-views'),
    sub('settings','偏好、备份与关于','Preferences, backup and About','program-identity about language alerts backup')
];
// Use the same task definitions as WB-11, including their ordering. Additional
// nodes are existing entry rows, not aliases for or copies of a capability.
const supplementalTask=new Map([
    ['inputs-tools','shared'],['cp2k-input','shared'],['vasp-input','shared'],['lammps-input','shared'],
    ['neb','optimization'],['batch','specialty']
]);
const supplementalEngine=new Map([
    ['inputs-tools','shared'],['cp2k-input','cp2k'],['vasp-input','vasp'],['lammps-input','lammps'],
    ['neb','vasp'],['batch','shared']
]);
const inputTaskSubgroups=inputTaskGroups.map(({id,title})=>Object.freeze({id,title}));
const inputEngineSubgroups=[
    sub('cp2k','CP2K','CP2K'),sub('vasp','VASP','VASP'),sub('lammps','LAMMPS','LAMMPS'),sub('shared','通用工具','Shared tools')
];
const enabledEngines=new Map([['cp2k-input','cp2k'],['vasp-input','vasp'],['lammps-input','lammps']]);
const declaredCapabilities=new Map(inputCapabilities.map(capability=>[capability.id,capability]));
const definitions=[
    group('all'),group('structure',structures),group('inputs'),group('results',results),
    group('visuals',visuals),group('jobs',jobs),group('help',help),group('other')
];
const directLocations=new Map(definitions.flatMap(g=>g.subgroups.flatMap(s=>s.ids.map(id=>[id,[g.id,s.id]]))));
function classify(row,inputAxis){
    const fixed=directLocations.get(row.id);
    if(fixed)return fixed;
    const supplemental=(inputAxis==='engine' ? supplementalEngine : supplementalTask).get(row.id);
    if(supplemental)return ['inputs',supplemental];
    const capability=declaredCapabilities.get(row.id);
    // A missing/mismatched assignment still has its original route and stays
    // findable under All and Other. Do not infer an engine from labels/keywords.
    if(!capability || row.capability?.id!==capability.id || row.capability.number!==capability.number ||
        row.capability.entryId!==capability.entryId)return ['other',null];
    const section=inputAxis==='engine' ?
        (capability.entryId===null ? 'shared' : enabledEngines.get(capability.entryId)) :
        inputTaskGroupFor(capability.number);
    return section ? ['inputs',section] : ['other',null];
}
const emptyRows=Object.freeze([]);
const entry=(id,title,rows)=>Object.freeze({id,title,rows,count:rows.length});

/**
 * Project the current filtered catalog rows. Each id appears once in All, once
 * in one other primary group, and once in that group's applicable subdivision.
 * Duplicates from callers combined by lookup are ignored without replacing the
 * first row object, and All always retains the caller's ordering.
 */
export function buildWorkspaceToolGroups(rows=[],{inputAxis='task'}={}){
    const axis=inputAxis==='engine' ? 'engine' : 'task';
    const ids=new Set(),all=[],classified=new Map(),sections=new Map();
    if(Array.isArray(rows))for(const row of rows){
        const id=row?.id;
        if(typeof id!=='string' || !id || ids.has(id))continue;
        ids.add(id);all.push(row);
        const [g,s]=classify(row,axis),key=g+'/'+s;
        if(!classified.has(g))classified.set(g,[]);
        classified.get(g).push(row);
        if(s!==null){
            if(!sections.has(key))sections.set(key,[]);
            sections.get(key).push(row);
        }
    }
    Object.freeze(all);
    const groups=definitions.map(g=>{
        const groupRows=g.id==='all' ? all : Object.freeze(classified.get(g.id) ?? []);
        const children=g.id==='inputs' ? (axis==='engine' ? inputEngineSubgroups : inputTaskSubgroups) : g.subgroups;
        const subgroups=Object.freeze([
            entry('all',labels.all,groupRows),
            ...children.map(child=>entry(child.id,child.title,Object.freeze(sections.get(g.id+'/'+child.id) ?? [])))
        ]);
        return Object.freeze({...entry(g.id,g.title,groupRows),subgroups});
    });
    return Object.freeze({total:all.length,inputAxis:axis,groups:Object.freeze(groups)});
}

/** Resolve a stale primary id, or stale subdivision after an input axis change. */
export function selectWorkspaceToolGroup(model,{group='all',subgroup='all'}={}){
    const groups=model?.groups;
    if(!Array.isArray(groups) || !groups.length)return {group:'all',subgroup:'all',rows:emptyRows,count:0};
    const primary=groups.find(g=>g.id===group) ?? groups[0];
    const secondary=primary.subgroups.find(s=>s.id===subgroup) ?? primary.subgroups[0];
    return {group:primary.id,subgroup:secondary.id,rows:secondary.rows,count:secondary.count};
}
