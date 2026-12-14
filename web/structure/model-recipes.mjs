import {buildSlab} from './surface-builder.mjs';
import {buildSupercell,coordinateTransform} from './geometry-edit.mjs';
import {generateAdsorption,adsorptionFrame,adsorptionBinding,replayBoundAdsorption} from './adsorption.mjs';
import {elementStyle} from './visual/elements.mjs';
import {cross,dot,norm,sub} from './periodic-distance.mjs';
import {exportStructure} from './index.mjs';
import {batchArchive} from './batch.mjs';
import {recipeOutput,reviewModelRecipes} from './model-recipes-review.mjs';

// A deliberately closed data language. No expressions, URLs, commands, path names,
// user-entered output names, or arbitrary property patching are part of the format.
const order=['slab','supercell','fixBottom','adsorb'];
const MAX_ATOMS=4096, MAX_SNAPSHOTS=24576, MAX_VARIANTS=8;
export const MAX_RECIPE_BYTES=16384;
const encoder=new TextEncoder(), zero=[0,0,0], all=[true,true,true];
const runs=new WeakMap();
const printable=data=>JSON.stringify(data,null,2)+'\n';
const own=(obj,name)=>Object.hasOwn(obj,name);
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
function requireThat(test,reason) {if(!test) throw Error(reason);}
function fields(obj,allowed,where) {
    requireThat(obj && typeof obj==='object' && [Object.prototype,null].includes(Object.getPrototypeOf(obj)),where+'须为 JSON 对象。');
    for(const key of Reflect.ownKeys(obj)) {
        const d=Object.getOwnPropertyDescriptor(obj,key);
        requireThat(allowed.includes(key) && own(d,'value') && d.enumerable && d.value!==undefined,where+'含未知或无效字段。');
    }
}
function array(value,min,max,label) {
    requireThat(Array.isArray(value) && value.length>=min && value.length<=max &&
        Reflect.ownKeys(value).length===value.length+1,label+'须包含 '+(min===max ? min : min+' 至 '+max)+' 项。');
    return Array.from({length:value.length},(_,i)=>{
        const d=Object.getOwnPropertyDescriptor(value,i);
        requireThat(d && own(d,'value') && d.enumerable,label+'含无效值。');
        return d.value;
    });
}
function number(n,lo,hi,label,integer=false) {
    requireThat(Number.isFinite(n) && n>=lo && n<=hi && (!integer || Number.isSafeInteger(n)),
        label+'须为 '+lo+' 至 '+hi+(integer?' 的整数。':'。'));
    return n;
}
// Expanded support lists can exceed 16 KiB when indented. Preserve the v1
// pretty form when possible, but never emit a recipe we cannot import.
export function recipeText(recipe) {
    const text=printable(recipe);
    if(encoder.encode(text).length<=MAX_RECIPE_BYTES) return text;
    const compact=JSON.stringify(recipe)+'\n';
    requireThat(encoder.encode(compact).length<=MAX_RECIPE_BYTES,'配方文件不能超过 16 KiB。');
    return compact;
}
function checkBinding(binding,kind) {
    const label='吸附位点绑定';
    fields(binding,['tilt','azimuth','count','layer','cutoff','surface','sites'],label);
    const count=number(binding.count,1,8,'每胞分子数',true);
    const surface=array(binding.surface,3,3,label).map(v=>array(v,3,3,label).map(n=>number(n,-1e9,1e9,label)));
    const [a,b,normal]=surface;
    requireThat(norm(cross(a,b))>0 && Math.abs(norm(normal)-1)<1e-7,'吸附面基向量无效。');
    const supports=kind==='top'?[1,1]:kind==='bridge'?[2,2]:[3,4];
    const sites=array(binding.sites,count,count,label).map(site=>{
        fields(site,['uv','support'],label);
        const uv=array(site.uv,2,2,label).map(n=>number(n,-1e-8,1,label));
        const support=array(site.support,...supports,label).map(host=>{
            fields(host,['id','element','shift'],label);
            const {id,element}=host;
            requireThat(Number.isSafeInteger(id) || (typeof id==='string' && /^[\p{L}\p{N}_.:+-]{1,80}$/u.test(id)),
                '支撑原子 ID 无效。');
            requireThat(typeof element==='string' && /^[A-Z][a-z]?$/.test(element) && elementStyle(element).z>0,'支撑元素无效。');
            const shift=array(host.shift,3,3,label).map(n=>number(n,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,label,true));
            requireThat(shift[2]===0,'支撑原子只允许面内周期像。');
            return {id,element,shift};
        });
        const keys=support.map(s=>JSON.stringify([String(s.id),s.shift]));
        requireThat(new Set(keys).size===support.length,'同一位点的支撑原子和周期像不可重复。');
        return {uv,support};
    });
    requireThat(new Set(sites.map(s=>JSON.stringify(s.uv))).size===count,'吸附构型中存在重复位点。');
    return {tilt:number(binding.tilt,0,90,'倾角'),azimuth:number(binding.azimuth,0,359.999999,'方位角'),count,
        layer:number(binding.layer,0,1.5,'顶层厚度 (Å)'),cutoff:number(binding.cutoff,.5,6,'邻接截断 (Å)'),surface,sites};
}

function checkStep(step,i) {
    const label='步骤 '+(i+1);
    const op=step && Object.getOwnPropertyDescriptor(step,'op')?.value;
    requireThat(order.includes(op),label+'不在允许的操作中。');
    if(op==='slab') {
        fields(step,['op','indices','layers','vacuum','placement','termination'],label);
        const termination=own(step,'termination') ? step.termination : 0;
        requireThat(Number.isFinite(termination) && termination>=0 && termination<1,'切面偏移须在 [0,1) 内。');
        const placement=own(step,'placement') ? step.placement : 'center';
        requireThat(['center','bottom'].includes(placement),'结构位置须为居中或置底。');
        const indices=array(step.indices,3,3,'晶面指数').map(n=>number(n,-12,12,'晶面指数',true));
        requireThat(indices.some(Boolean),'晶面指数不能全为 0。');
        return {op,indices,layers:number(step.layers,1,64,'晶面重复数',true),vacuum:number(step.vacuum,0.1,200,'总真空 (Å)'),
            ...(placement!=='center' && {placement}),...(termination!==0 && {termination})};
    }
    if(op==='supercell') {
        fields(step,['op','repeats'],label);
        const repeats=array(step.repeats,3,3,'扩胞倍数').map(n=>number(n,1,16,'扩胞倍数',true));
        requireThat(repeats.some(n=>n>1),'扩胞至少有一个方向大于 1。');
        return {op,repeats};
    }
    if(op==='fixBottom') {
        // Keep v1's op and omit default options so older recipes serialize identically.
        fields(step,['op','count','tolerance','region','mode'],label);
        const region=own(step,'region') ? step.region : 'bottom', mode=own(step,'mode') ? step.mode : 'layers';
        requireThat(['bottom','middle'].includes(region),'固定区域须为底部或中间。');
        requireThat(['layers','percent','atoms'].includes(mode),'请选择按层数、原子比例或原子个数固定。');
        const {count}=step;
        if(mode==='percent') requireThat(Number.isFinite(count) && count>0 && count<=100,'固定原子比例须大于 0 且不超过 100%。');
        else if(mode==='atoms') number(count,1,MAX_ATOMS,'固定原子个数',true);
        else number(count,1,64,'固定层数',true);
        return {op,count,tolerance:number(step.tolerance,0,2,'分层容差 (Å)'),
            ...(region!=='bottom' && {region}),...(mode!=='layers' && {mode})};
    }
    fields(step,['op','adsorbate','site','height','candidate','binding'],label);
    requireThat(['CO','CHO'].includes(step.adsorbate) && ['top','bridge','hollow'].includes(step.site),
        '只支持 CO 或 CHO，以及顶位、桥位或空位。');
    const base={op,adsorbate:step.adsorbate,site:step.site,height:number(step.height,.1,8,'吸附高度 (Å)')};
    if(own(step,'binding')) {
        requireThat(!own(step,'candidate'),'绑定吸附位点时不能同时指定序号。');
        return {...base,binding:checkBinding(step.binding,step.site)};
    }
    return {...base,candidate:own(step,'candidate') ? number(step.candidate,1,16,'同类位点序号',true) : 1};
}

// A selected candidate is not an instruction to repeat the original search.
// Save just its explicit pose and site identities, never other candidates,
// paths, or the source atoms. Check the current slab and reserved IDs now as
// well as on replay so that a stale preview cannot become a different model.
export function recipeAdsorptionStep(run,index,{reservedIds=[]}={}) {
    const binding=adsorptionBinding(run,index), item=run.candidates[index];
    const step=checkStep({op:'adsorb',adsorbate:run.adsorbate,site:item.sites[0].kind,height:item.height,binding},0);
    const built=replayBoundAdsorption(run.source,step,reservedIds).candidates[0];
    requireThat(JSON.stringify(built.added)===JSON.stringify(item.added),'吸附预览已变化，请重新生成并选择构型。');
    return step;
}
function variantsOf(recipe) {
    const {steps,sweep}=recipe;
    if(!sweep) return [steps];
    // One scalar or one hkl triple at a time, never a Cartesian product.
    return sweep.values.map(value=>steps.map((s,i)=>i===sweep.step-1 ? checkStep({...s,[sweep.field]:value},i) : s));
}

// Keep the v1 sourceId authoritative and byte-for-byte compatible. These
// optional hashes explain a mismatch; they cannot authorize a replay.
const perAtom=['species','positions','masks','properties'];
const aspects=['cell','pbc','ids','order','basis','reserved',...perAtom];
const proofKeys=[...aspects,...perAtom.map(k=>k+'Set')];
const hash=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
const sourceChecks=new WeakMap();
function parseSourceProof(proof) {
    fields(proof,['schema','atomCount',...proofKeys,'link'],'源结构分项指纹');
    requireThat(proof.schema===1 && [...proofKeys,'link'].every(k=>own(proof,k) && hash(proof[k])),
        '源结构分项指纹格式不正确。');
    const atomCount=number(proof.atomCount,1,MAX_ATOMS,'源结构原子数',true);
    return {schema:1,atomCount,...Object.fromEntries(proofKeys.map(k=>[k,proof[k]])),link:proof.link};
}

export function validateModelRecipe(input) {
    if(typeof input==='string') {
        requireThat(input.length<=MAX_RECIPE_BYTES && encoder.encode(input).length<=MAX_RECIPE_BYTES,'配方文件不能超过 16 KiB。');
        try {input=JSON.parse(input.replace(/^\uFEFF/,''));}
        catch {throw Error('配方不是有效的 JSON。请检查括号、逗号和引号。');}
    }
    fields(input,['version','sourceId','sourceProof','steps','sweep'],'配方');
    requireThat(input.version===1,'仅支持版本 1 的建模配方。');
    const steps=array(input.steps,1,4,'步骤').map(checkStep);
    requireThat(steps.every((s,i)=>i===0 || order.indexOf(steps[i-1].op)<order.indexOf(s.op)),
        '每项操作最多一次，顺序为：切面与真空、扩胞、固定原子、吸附。');
    const recipe={version:1,steps};
    if(own(input,'sourceId')) {
        requireThat(hash(input.sourceId),'配方的源结构指纹格式不正确。');
        recipe.sourceId=input.sourceId;
    }
    if(own(input,'sourceProof')) {
        requireThat(recipe.sourceId,'源结构分项指纹必须与总指纹一起使用。');
        recipe.sourceProof=parseSourceProof(input.sourceProof);
    }
    if(own(input,'sweep')) {
        const sweep=input.sweep;
        fields(sweep,['step','field','values'],'批量参数');
        const step=number(sweep.step,1,steps.length,'批量步骤序号',true), field=sweep.field;
        const target=steps[step-1];
        requireThat((['layers','indices','vacuum','height'].includes(field) && own(target,field)) ||
            (field==='termination' && target.op==='slab'),
            '批量参数须对应已启用的晶面、切面偏移、重复数、真空或吸附高度。');
        const values=array(sweep.values,1,MAX_VARIANTS,'批量值');
        recipe.sweep={step,field,values};
        const clean=variantsOf(recipe).map(group=>group[step-1][field] ?? 0);
        requireThat(new Set(clean.map(x=>JSON.stringify(x))).size===clean.length,'请移除重复的批量值。');
        recipe.sweep.values=clean;
    }
    return recipe;
}

const xyz=v=>Array.isArray(v) && v.length===3 && [0,1,2].every(i=>Number.isFinite(v[i]));
const flags=v=>Array.isArray(v) && v.length===3 && [0,1,2].every(i=>typeof v[i]==='boolean');
function checkSource(frame,basis) {
    requireThat(Array.isArray(frame?.atoms) && frame.atoms.length && frame.atoms.length<=MAX_ATOMS,
        '源结构须包含 1 至 '+MAX_ATOMS+' 个原子。');
    requireThat(frame.units==='angstrom' && flags(frame.pbc) && (!frame.pbcKnown || (flags(frame.pbcKnown) && frame.pbcKnown.every(Boolean))),
        '请使用 Å 坐标并确认全部周期边界。');
    requireThat(!frame.lammps && !frame.pdbBonds?.length && !frame.fileBonds?.length && !frame.lammpsBonds?.length && !frame.bonds?.length,
        '配方不处理带键拓扑或 LAMMPS 类型的结构，请先转换为几何结构。');
    requireThat(Array.isArray(frame.cell) && frame.cell.length===3 && frame.cell.every(xyz) && xyz(frame.origin??zero),'需要完整晶胞和有限原点。');
    coordinateTransform(frame.cell,frame.origin??zero);
    const ids=new Set();
    for(const a of frame.atoms) {
        requireThat(xyz(a?.position) && typeof a.element==='string' && /^[A-Z][a-z]?$/.test(a.element) && elementStyle(a.element).z>0,
            '请先补齐所有元素和有限原子坐标。');
        requireThat(a.occupancy===undefined || a.occupancy===1,'配方不支持部分占位或无序位点。');
        requireThat((Number.isSafeInteger(a.id) || (typeof a.id==='string' && a.id.length>0 && a.id.length<=80)) &&
            !ids.has(String(a.id)),'原子 ID 必须有效且唯一。');
        ids.add(String(a.id));
        requireThat(a.movable==null || flags(a.movable),'固定方向标记不完整。');
        if(a.movable?.some(Boolean) && a.movable.includes(false))
            requireThat(['lattice','cartesian'].includes(basis),'部分固定时须说明约束坐标基。');
    }
}
function checkBudget(source,groups) {
    let total=0;
    for(const steps of groups) {
        let count=source.atoms.length, pbc=source.pbc;
        for(const step of steps) {
            if(step.op==='slab') {
                requireThat(pbc.every(Boolean),'切面需要三维周期基底。');
                count*=step.layers;pbc=[true,true,false];
            } else if(step.op==='supercell') {
                requireThat(step.repeats.every((n,i)=>n===1 || pbc[i]),'不可沿非周期方向扩胞。');
                count*=step.repeats.reduce((p,n)=>p*n,1);
            } else {
                requireThat(pbc[0] && pbc[1],'固定原子或放置吸附物需要 a、b 两轴周期。');
                if(step.op==='adsorb') {
                    requireThat(count<=2500,'吸附前的基底不能超过 2500 个原子。');
                    count+=(step.adsorbate==='CO'?2:3)*(step.binding?.count??1);
                }
            }
            total+=count;
            requireThat(count<=MAX_ATOMS && total<=MAX_SNAPSHOTS,'规模过大：每帧最多 '+MAX_ATOMS+' 个原子，全部步骤合计最多 '+MAX_SNAPSHOTS+' 个原子。');
        }
    }
    return total;
}
// Bind files to input geometry, ordered species, IDs and constraint semantics;
// deliberately exclude filesystem paths, connection data and document labels.
function geometryOnly(frame) {
    // Strip calculation/trajectory properties that no longer describe a model.
    // Don't let repeated sites or variants share mask/position arrays.
    const atoms=frame.atoms.map(({id,element,position,movable,mass,label})=>({
        id,element,position:[...position],...(movable && {movable:[...movable]}),
        ...(Number.isFinite(mass) && {mass}),...(typeof label==='string' && label.length<=80 && {label})
    }));
    return {atoms,units:'angstrom',pbc:[...frame.pbc],pbcKnown:[...all],
        cell:frame.cell.map(row=>[...row]),origin:[...(frame.origin??zero)],
        ...(frame.slab && {slab:structuredClone(frame.slab)}),speciesChanged:true};
}
async function fingerprint(frame,basis,reserved) {
    const data=[frame.units,frame.cell,frame.origin??zero,frame.pbc,basis,reserved,
        frame.atoms.map(a=>[a.id,a.element,a.position,a.movable??null,a.mass??null,a.label??null,a.occupancy??1])];
    return digestOf(data);
}
async function digestOf(data) {
    requireThat(globalThis.crypto?.subtle,'当前环境不能校验源结构，请在桌面工作台中重放配方。');
    const digest=await globalThis.crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(data)));
    return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
const normalizedIds=values=>[...new Set([...values].map(String))].sort();
// Detect a stale, mixed or edited diagnostic block. This is not a signature
// of its author. Never substitute a matching group of hashes for sourceId.
const linkProof=(id,proof)=>digestOf([id,proof.schema,proof.atomCount,...proofKeys.map(k=>proof[k])]);
async function sourceProof(frame,basis,reserved) {
    const {atoms}=frame;
    // A pure input reorder must not be reported as movement or a new mask.
    // ID membership uses the original JSON types, including large string IDs.
    const ordered=atoms.slice().sort((a,b)=>String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0);
    const data={
        cell:[frame.units,frame.cell,frame.origin??zero],pbc:frame.pbc,
        ids:ordered.map(a=>a.id),order:atoms.map(a=>a.id),basis:basis??null,reserved,
        species:ordered.map(a=>a.element),positions:ordered.map(a=>a.position),
        masks:ordered.map(a=>a.movable??null),properties:ordered.map(a=>[a.mass??null,a.label??null,a.occupancy??1])
    };
    // Without the same IDs compare only multisets. Preserve multiplicity,
    // but never claim a specific atom moved based on a different ordering.
    for(const k of perAtom) data[k+'Set']=data[k].map(v=>JSON.stringify(v)).sort();
    const [sourceId,...hashes]=await Promise.all([fingerprint(frame,basis,reserved),...proofKeys.map(k=>digestOf(data[k]))]);
    const proof={schema:1,atomCount:ordered.length,...Object.fromEntries(proofKeys.map((k,i)=>[k,hashes[i]]))};
    proof.link=await linkProof(sourceId,proof);
    return {sourceId,sourceProof:proof};
}

async function describeMismatch(source,recipe,target,signal) {
    const old=recipe.sourceProof, now=target.sourceProof;
    let evidence=!old?'legacy':await linkProof(recipe.sourceId,old)===old.link?'available':'inconsistent';
    const differences=[];
    let byId=false;
    if(evidence==='available') {
        byId=old.ids===now.ids;
        for(const key of aspects) {
            if(!byId && key==='order') continue;
            const k=!byId && perAtom.includes(key)?key+'Set':key;
            if(old[k]!==now[k]) differences.push(key);
        }
        if(!differences.length || (byId && old.atomCount!==now.atomCount)) {
            evidence='inconsistent';differences.length=0;
        }
    }
    signal?.throwIfAborted();
    const review=Object.freeze({mismatch:true,originalId:recipe.sourceId,currentId:target.sourceId,evidence,
        differences:Object.freeze(differences),byId:evidence==='available' && byId,
        originalCount:evidence==='available'?old.atomCount:null,currentCount:now.atomCount});
    sourceChecks.set(review,{source,recipe:recipeText(recipe)});
    return review;
}

export async function inspectRecipeSource(source,input,{constraintBasis,reservedIds=[],signal}={}) {
    signal?.throwIfAborted();
    const recipe=validateModelRecipe(input);
    requireThat(recipe.sourceId,'配方尚未绑定源结构。');
    checkSource(source,constraintBasis);
    const target=await sourceProof(source,constraintBasis,normalizedIds(reservedIds));
    signal?.throwIfAborted();
    if(recipe.sourceId===target.sourceId) return {mismatch:false,currentId:target.sourceId};
    return describeMismatch(source,recipe,target,signal);
}

// No unbound intermediate: adopting is a separate action for precisely the
// recipe and source the user reviewed. A changed frame, mask, reserved ID,
// recipe or previous confirmation requires a new review. Replay still checks
// every step, including bound adsorption sites, against the new fingerprint.
export async function adoptRecipeSource(source,input,review,{confirm=false,constraintBasis,reservedIds=[],signal}={}) {
    signal?.throwIfAborted();
    const seen=sourceChecks.get(review), recipe=validateModelRecipe(input);
    requireThat(confirm===true,'请先核对差异并确认改用当前结构。');
    const stale='配方或当前结构已变化，请重新核对源结构。';
    requireThat(seen && seen.source===source && seen.recipe===recipeText(recipe),stale);
    checkSource(source,constraintBasis);
    const reserved=normalizedIds(reservedIds);
    const target=await sourceProof(source,constraintBasis,reserved);
    requireThat(target.sourceId===review.currentId && target.sourceId===await fingerprint(source,constraintBasis,reserved),stale);
    signal?.throwIfAborted();
    requireThat(sourceChecks.delete(review),stale);
    return {...recipe,...target};
}

function protectIds(source,generated,reserved) {
    if(!reserved.length) return generated;
    const used=new Set([...reserved,...generated.atoms.map(a=>String(a.id))]);
    const blocked=new Set(reserved);
    let next=1;
    return {...generated,atoms:generated.atoms.map((a,i)=>{
        if(i<source.atoms.length || !blocked.has(String(a.id))) return a;
        while(used.has(String(next))) next++;
        used.add(String(next));
        return {...a,id:next++};
    })};
}
// Work in the signed surface coordinate, not world Z or fractional c. The
// geometric midpoint excludes vacuum, even for an off-centre or tilted slab.
function slabProfile(frame) {
    const [a,b,c]=frame.cell, axis=cross(a,b), length=norm(axis), volume=dot(c,axis);
    requireThat(Number.isFinite(length) && length>0 && Number.isFinite(volume) && volume!==0,'晶胞法向无效。');
    const normal=axis.map(v=>v*Math.sign(volume)/length), height=dot(c,normal);
    const points=frame.atoms.map(({id,position},index)=>({id,index,z:dot(sub(position,frame.origin??zero),normal)}));
    const zs=points.map(p=>p.z), low=Math.min(...zs), high=Math.max(...zs);
    const span=high-low, gap=height-span;
    requireThat(height>0 && Number.isFinite(span) && Number.isFinite(gap),'晶胞高度或原子投影无效。');
    return {normal,points,gap,midpoint:low+span/2,lowerGap:low,upperGap:height-high};
}
function groupPlanes(points,tolerance) {
    const planes=[];
    for(const {id,z} of points.sort((a,b)=>a.z-b.z)) {
        // Compare with the first atom, not the previous atom, so rumpling
        // cannot chain adjacent planes together. Rank planes by mean height.
        if(!planes.length || z-planes.at(-1).first>tolerance+1e-7)
            planes.push({first:z,z,ids:[],index:planes.length});
        const plane=planes.at(-1);
        plane.ids.push(id);
        plane.z+=(z-plane.z)/plane.ids.length;
    }
    return planes;
}
function percentQuota(percent,n) {
    // ceil(n * percent / 100), avoiding an extra atom from floating-point
    // roundoff at an exact threshold (e.g. 64.4% of 250 = 161).
    const base=Math.floor(n*percent/100);
    return base+Number(base*100/n<percent);
}
function fixRegion(frame,{count,tolerance,region='bottom',mode='layers'}) {
    const {normal,points,gap,midpoint}=slabProfile(frame);
    requireThat(!frame.pbc[2] || gap>=3.5,'三维周期基底的外侧空隙不足 3.5 Å，请先切面并确认没有跨边界。');
    // Round only the ranking keys to suppress projection noise. Equal
    // distances prefer the lower side; equal heights retain input order.
    const key=x=>Math.abs(x)<1e6 ? Math.round(x*1e9)/1e9 : x;
    const distance=p=>region==='middle' ? key(Math.abs(p.z-midpoint)) : 0;
    const rank=(a,b)=>distance(a)-distance(b) || key(a.z)-key(b.z) || a.index-b.index;
    const n=points.length;
    let held,heights=[],amount;
    if(mode==='layers') {
        const planes=groupPlanes(points,tolerance);
        heights=planes.map(p=>p.first);
        requireThat(count<heights.length,'仅识别出 '+heights.length+' 层，必须至少保留一层不作整层固定。');
        held=planes.sort(rank).slice(0,count).flatMap(p=>p.ids);
        amount=count+' / '+heights.length+' 层';
    } else {
        // Atom quotas are exact, may split planes, and include already-fixed
        // sites in the selected region. Do not silently round to a whole plane.
        const quota=mode==='percent' ? percentQuota(count,n) : count;
        requireThat(quota<n,'本步要固定 '+quota+' 个原子，当前共 '+n+' 个，至少保留一个可动原子。');
        held=points.sort(rank).slice(0,quota).map(p=>p.id);
        amount=mode==='percent' ? count+'%' : '按个数';
    }
    const selection=new Set(held);
    const atoms=frame.atoms.map(atom=>selection.has(atom.id) ? {...atom,movable:[false,false,false]} :
        atom.movable ? atom : {...atom,movable:[...all]});
    const fixed=atom=>atom.movable?.every(v=>!v);
    const totalFixed=atoms.filter(fixed).length, newlyFixed=totalFixed-frame.atoms.filter(fixed).length;
    requireThat(totalFixed<n,'所有原子均已固定，请检查已有约束。');
    const note=(region==='middle'?'中间 ':'底部 ')+amount+' · 固定 '+held.length+' 个原子'+
        (totalFixed>newlyFixed ? '（新增 '+newlyFixed+'，累计 '+totalFixed+'）' : '');
    return {frame:{...frame,atoms},details:{region,mode,held,heights,normal,midpoint,newlyFixed,totalFixed},note};
}
function delta(before,after) {
    const previous=new Map(before.atoms.map(a=>[a.id,a]));
    const addedIds=[],changedIds=[];
    for(const atom of after.atoms) {
        const old=previous.get(atom.id);
        if(!old) addedIds.push(atom.id);
        else if(norm(sub(atom.position,old.position))>1e-8 ||
            (old.movable??all).some((v,i)=>v!==(atom.movable??all)[i])) changedIds.push(atom.id);
    }
    return {addedIds,changedIds};
}
async function replayStep(source,step,constraintBasis,reservedIds,signal) {
    if(step.op==='slab') {
        const placement=step.placement??'center', bottom=placement==='bottom';
        const termination=step.termination??0;
        const cut=buildSlab(source,{...step,vacuumSide:bottom?'upper':'split',termination,constraintBasis});
        const frame=protectIds(source,cut.frame,reservedIds);
        const {normal,lowerGap,upperGap}=slabProfile(frame), lower=bottom?0:step.vacuum/2;
        requireThat(Math.abs(lowerGap-lower)<1e-7 && Math.abs(upperGap-(step.vacuum-lower))<1e-7,
            '切面后的实际真空位置与配方不符，请检查晶胞和坐标。');
        return {frame,details:{planes:cut.planes,indices:cut.indices,spacing:cut.spacing,thickness:cut.thickness,gap:cut.gap,
            placement,termination,bottom:cut.bottom,top:cut.top,normal,lowerGap:cut.lowerGap,upperGap:cut.upperGap},
            note:'切面 ('+cut.indices.join(' ')+') · 偏移 '+termination+' · '+cut.planes+' 个原子面 · 真空 '+step.vacuum+' Å · '+(bottom?'结构置底':'结构居中')};
    }
    if(step.op==='supercell') {
        const {frame,wrapped}=buildSupercell(source,step.repeats,{reservedIds});
        return {frame,details:{wrapped},note:'扩胞 '+step.repeats.join(' × ')};
    }
    if(step.op==='fixBottom') return fixRegion(source,step);
    const {adsorbate,site,height,candidate}=step;
    if(step.binding) {
        const run=replayBoundAdsorption(source,step,reservedIds,signal);
        const {sites,tilt,azimuth,coverage,closest,remainingGap}=run.candidates[0];
        const supportIds=sites.flatMap(s=>s.support.map(a=>a.id));
        const note=adsorbate+' × '+sites.length+' · '+site+' · '+tilt+'° / '+azimuth+'° · 支撑 ID '+
            sites.map(s=>s.support.map(a=>a.id).join('/')).join(' · ');
        return {frame:adsorptionFrame(run,0),details:{supportIds,closest,gap:remainingGap,coverage,
            verifiedSites:adsorptionBinding(run,0).sites},note};
    }
    const run=await generateAdsorption(source,{adsorbate,site,height,limit:candidate,signal,reservedIds,
        layer:.35,cutoff:3.4,tilts:[0],azimuths:[0],counts:[1]});
    const index=candidate-1, target=run.candidates[index];
    requireThat(target,'没有找到指定序号的吸附位点。请调整位点类型或序号。');
    requireThat(!target.blocked,'该位点存在短接触或边界冲突，未自动替换位点。请调整高度或序号。');
    const supportIds=target.sites[0].support.map(a=>a.id);
    return {frame:adsorptionFrame(run,index),details:{supportIds,closest:target.closest,gap:target.remainingGap},
        note:adsorbate+' · '+site+' #'+candidate+' · 支撑 ID '+supportIds.join('/')};
}

// The strict API remains all-or-nothing. The inspector explicitly opts in
// to case isolation for sweeps. Schema, source identity and aggregate memory
// limits are always checked before the first frame is generated.
export async function replayModelRecipe(source,input,options={}) {
    return replayCases(source,input,options);
}

async function verifiedRun(run) {
    const record=runs.get(run);
    requireThat(record && record.recipe===recipeText(run.recipe) && run.constraintBasis===record.constraintBasis &&
        record.sourceId===await fingerprint(run.source,record.constraintBasis,record.reserved) &&
        record.digest===await digestOf(run.variants),
        '配方或源结构已变更，请重新预览。');
    return record;
}

export async function retryModelVariant(run,index,value,{signal,onProgress,reservedIds}={}) {
    signal?.throwIfAborted();
    const record=await verifiedRun(run);
    requireThat(run.recipe.sweep && Number.isInteger(index) && run.variants[index]?.failure,'只能重试失败的批量构型。');
    const recipe=JSON.parse(record.recipe);
    recipe.sweep.values[index]=value;
    return replayCases(run.source,recipe,{constraintBasis:record.constraintBasis,reservedIds:reservedIds??record.reserved,
        signal,onProgress,allowPartial:true},{run,index});
}

async function replayCases(source,input,{constraintBasis,reservedIds=[],signal,onProgress,allowPartial=false},retry) {
    signal?.throwIfAborted();
    const recipe=validateModelRecipe(input), groups=variantsOf(recipe);
    checkSource(source,constraintBasis);
    const reserved=normalizedIds(reservedIds), snapshot=geometryOnly(source);
    const target=await sourceProof(source,constraintBasis,reserved), {sourceId}=target;
    signal?.throwIfAborted();
    // Show a changed boundary even when it would also block a slab step.
    if(recipe.sourceId && recipe.sourceId!==sourceId) {
        const error=Error('源结构指纹不匹配，请核对差异后再决定是否改用当前结构。');
        error.sourceReview=await describeMismatch(source,recipe,target,signal);
        throw error;
    }
    Object.assign(recipe,target);
    const isolate=allowPartial && Boolean(recipe.sweep);
    const rejected=new Map();
    if(isolate) {
        let total=0;
        for(const [v,steps] of groups.entries()) {
            try { total+=checkBudget(source,[steps]); }
            catch(error) { rejected.set(v,{step:null,message:error.message}); }
        }
        requireThat(total<=MAX_SNAPSHOTS,'规模过大：全部步骤合计最多 '+MAX_SNAPSHOTS+' 个原子。');
    } else checkBudget(source,groups);
    const variants=[];
    for(const [v,steps] of groups.entries()) {
        if(retry && v!==retry.index) { variants.push(retry.run.variants[v]); continue; }
        if(rejected.has(v)) { variants.push({failure:rejected.get(v)}); continue; }
        const history=[];
        let failure;
        let current=snapshot;
        for(const [i,step] of steps.entries()) {
            signal?.throwIfAborted();
            onProgress?.({variant:v+1,variants:groups.length,step:i+1,steps:steps.length});
            await pause();
            signal?.throwIfAborted();
            try {
                const {frame:built,note,details}=await replayStep(current,step,constraintBasis,reserved,signal);
                const frame=geometryOnly(built);
                checkSource(frame,constraintBasis);
                const before=current.atoms.length, after=frame.atoms.length;
                const summary=note+' · '+before+' → '+after+' 原子';
                history.push({frame,step,summary,before,after,details,...delta(current,frame)});
                current=frame;
            } catch(error) {
                signal?.throwIfAborted();
                if(!isolate || error.name==='AbortError') throw Error('第 '+(v+1)+' 组，第 '+(i+1)+' 步：'+error.message);
                failure={step:i+1,message:error.message};
                break;
            }
        }
        variants.push(failure?{failure}:{steps:history,frame:current});
    }
    signal?.throwIfAborted();
    requireThat(sourceId===await fingerprint(source,constraintBasis,reserved),'重放期间源结构已变化，请重试。');
    if(retry) await verifiedRun(retry.run);
    const result={source,recipe,variants,constraintBasis};
    runs.set(result,{sourceId,reserved,constraintBasis,recipe:recipeText(recipe),digest:await digestOf(variants)});
    signal?.throwIfAborted();
    return result;
}

export function recipeNeedsReview(frame) {
    return !frame.pbc.every(Boolean) || Boolean(frame.origin?.some(x=>Math.abs(x)>1e-10));
}
export async function packModelRecipes(run,{format='extxyz',confirmPeriodic=false,confirmExclusions=false,recipeOnly=false,signal}={}) {
    signal?.throwIfAborted();
    const record=await verifiedRun(run);
    requireThat(['extxyz','poscar'].includes(format),'请选择 ExtXYZ 或 POSCAR。');
    const files=[{name:'recipe.json',text:record.recipe}], models=[];
    const poscar=format==='poscar';
    if(!recipeOnly) {
        const cases=reviewModelRecipes(run,format);
        requireThat(cases.some(c=>c.canExport),'没有通过导出体检的构型。');
        requireThat(cases.every(c=>c.canExport) || confirmExclusions===true,'请确认排除失败或未通过体检的构型。');
        if(poscar && run.variants.some((v,i)=>cases[i].canExport && recipeNeedsReview(v.frame))) {
            requireThat(confirmPeriodic===true,'请确认仅在 POSCAR 副本中转为三维周期并平移到零原点。');
        }
        for(const [i,variant] of run.variants.entries()) {
            signal?.throwIfAborted();
            if(!cases[i].canExport) continue;
            const {frame,translation}=recipeOutput(variant.frame,format);
            const inputPbc=variant.frame.pbc;
            const {text,warnings}=exportStructure(frame,format,{constraintBasis:run.constraintBasis,precision:12});
            const file=String(i+1).padStart(3,'0')+'/'+(poscar?'POSCAR':'structure.extxyz');
            const order=poscar ? [...new Set(frame.atoms.map(a=>a.element))].flatMap(e=>frame.atoms.filter(a=>a.element===e)) : frame.atoms;
            models.push({file,model:i+1,steps:variant.steps.map(({frame,...info})=>info),warnings,inputPbc,outputPbc:frame.pbc,
                outputTranslation:translation,outputAtomIds:order.map(a=>a.id),outputElements:order.map(a=>a.element)});
            files.push({name:file,text});
            await pause();
        }
        const manifest={version:1,sourceId:record.sourceId,format,units:'angstrom',constraintBasis:run.constraintBasis,
            note:'Initial geometries only, not relaxed. Verify vacuum, masks, contact distances and POTCAR order. No jobs submitted.',
            conventions:'Slab: termination offset is a fraction of one plane period in [0,1), default 0; center splits vacuum (default), bottom puts it above. '+
                'Fix: a/b normal toward +c; bottom (default) or nearest the midpoint of atomic extrema. '+
                'Layers (default): full planes ranked by mean height. Atoms or ceil(percent of all atoms) may split planes. '+
                'Ties: lower height then input order. Existing constraints are retained. Adsorption: C-bound; bound sites use the stored support IDs, species, periodic images, surface basis and in-plane coordinates. '+
                'Angles in degrees. Legacy: one molecule, tilt/azimuth 0, layer 0.35 Å, cutoff 3.4 Å, 1-based site index within type.',
            cases,models};
        await verifiedRun(run);
        files.push({name:'manifest.json',text:printable(manifest)});
    }
    signal?.throwIfAborted();
    requireThat(files.reduce((sum,f)=>sum+encoder.encode(f.text).length,0)<=24*1024*1024,'导出超过 24 MiB，请缩小批量。');
    const bytes=await batchArchive(files).arrayBuffer();
    signal?.throwIfAborted();
    return {name:recipeOnly?'model-recipe.zip':'model-recipes.zip',bytes};
}
