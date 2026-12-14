import {coordinateTransform,knownPeriodicAxes} from './geometry-edit.mjs';
import {add,sub,dot,cross,norm,nearestImageSolver,imagesWithinSolver} from './periodic-distance.mjs';
import {elementStyle} from './visual/elements.mjs';
import {exportStructure} from './index.mjs';
import {batchArchive} from './batch.mjs';

const scale=(v,k)=>v.map(x=>x*k);
const unit=v=>scale(v,1/norm(v));
const EPS=1e-6, RAD=Math.PI/180;
const periodic=[true,true,true], lateral=[true,true,false];
const kinds=['top','bridge','hollow'];
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
const radius=atom=>elementStyle(atom.element).covalent;
const validPoint=v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
function range(n,lo,hi,label,integer=false) {
    if (!Number.isFinite(n) || n<lo || n>hi || (integer && !Number.isSafeInteger(n)))
        throw Error(label+'须为 '+lo+' 至 '+hi+(integer ? ' 的整数。' : '。'));
    return n;
}
function checkedImage(solve,delta) {
    const result=solve(delta);
    if (!result) throw Error('无法可靠求出该晶胞的周期最短距离。');
    return result;
}

// Geometric surface sites, not a symmetry reduction or a stability ranking.
// Work in the actual a-b plane; heights are measured towards the +c side.
export function adsorptionSites(frame,{cutoff=3.4,layer=.35}={}) {
    range(cutoff,.5,6,'邻接截断 (Å)');range(layer,0,1.5,'顶层厚度 (Å)');
    if (frame?.units!=='angstrom' || !frame.cell || !knownPeriodicAxes(frame).slice(0,2).every(Boolean) ||
        typeof frame.pbc?.[2]!=='boolean' || (frame.pbcKnown && frame.pbcKnown[2]!==true))
        throw Error('需要已知 Å 单位、a/b 周期且 c 边界已确认的 slab。');
    if (frame.lammps) throw Error('此工具不分配 LAMMPS 类型或拓扑。请先导出并重新打开 POSCAR 或 ExtXYZ。');
    range(frame.atoms?.length,1,2500,'基底原子数',true);
    const origin=frame.origin ?? [0,0,0], [a,b,c]=frame.cell, transform=coordinateTransform(frame.cell,origin);
    const axis=unit(a), perpendicular=unit(cross(a,b));
    const normal=dot(perpendicular,c)>0 ? perpendicular : scale(perpendicular,-1);
    const tangent=cross(normal,axis), span=dot(c,normal), ids=new Set();
    const atoms=frame.atoms.map(({position,id,element})=>{
        if (!validPoint(position) || id==null || ids.has(String(id))) throw Error('基底需要有限坐标和唯一原子 ID。');
        ids.add(String(id));
        if (!radius({element})) throw Error('请先为所有基底原子指定有共价半径的元素。');
        return {position,id,z:dot(sub(position,origin),normal)};
    });
    const hi=Math.max(...atoms.map(a=>a.z)), lo=Math.min(...atoms.map(a=>a.z));
    const gap=span-(hi-lo);
    if (!(gap>=3.5)) throw Error('沿 c 法向的外侧空隙不足 3.5 Å。请先切出 slab、补足真空，并确保基底未跨 c 边界。');
    const surface=atoms.filter(a=>hi-a.z<=layer+EPS);
    range(surface.length,1,96,'顶层原子数（可减小顶层厚度）',true);
    const sites=[], seen=new Set(), images=imagesWithinSolver(frame.cell,lateral);
    let budget=600000;
    const spend=()=>{if (--budget<0) throw Error('面内周期搜索过大，请减小邻接截断或顶层厚度。');};
    const project=v=>[dot(v,axis),dot(v,tangent)];
    for (const center of surface) {
        const nearby=[];
        // Include all possible boundary/interior points of an empty circle
        // with diameter <= sqrt(2)*cutoff, even across a skew cell edge.
        for (const other of surface) {
            images(sub(other.position,center.position),Math.hypot(Math.SQRT2*cutoff+EPS,layer+EPS),({delta,shift})=>{
                const xy=project(delta), distance=norm(xy);
                if (other===center && !shift.some(Boolean)) return;
                if (distance<EPS) throw Error('顶层包含面内重合的原子，请缩小顶层厚度或检查原子位置。');
                if (nearby.length>=64) throw Error('顶层邻居过密，请减小截断。');
                nearby.push({id:other.id,z:other.z,shift,xy,distance});
            },spend);
        }
        function register(kind,xy,ring=[]) {
            const dz=ring.reduce((total,s)=>total+s.z-center.z,0)/(1+ring.length);
            const raw=add(add(center.position,scale(normal,dz)),add(scale(axis,xy[0]),scale(tangent,xy[1])));
            const xyz=transform.toFractional(raw), offset=xyz.map((v,i)=>i===2 ? 0 : Math.floor(v+1e-9));
            const wrapped=sub(xyz,offset), point=transform.toCartesian(wrapped);
            const key=kind+':'+wrapped.map(n=>Math.round(n*1e7)).join(',');
            if (seen.has(key)) return;
            seen.add(key);
            const support=[{id:center.id,shift:[0,0,0]},...ring].map(({id,shift})=>({id,shift:sub(shift,offset)}));
            sites.push({kind,point,uv:wrapped.slice(0,2),support});
        }
        register('top',[0,0]);
        const neighbors=nearby.filter(v=>v.distance<=cutoff+EPS);
        for (const [i,p] of neighbors.entries()) {
            const midpoint=scale(p.xy,.5);
            // Strict Gabriel edge: square diagonals belong to the hollow.
            if (nearby.every(q=>q===p || norm(sub(q.xy,midpoint))>p.distance/2+EPS))
                register('bridge',midpoint,[p]);
            for (const q of neighbors.slice(i+1)) {
                spend();
                const [x,y]=p.xy, [u,v]=q.xy, det=2*(x*v-y*u);
                if (Math.abs(det)<EPS) continue;
                const d=p.distance**2, e=q.distance**2;
                const xy=[(v*d-y*e)/det,(x*e-u*d)/det], r=norm(xy);
                if (r>cutoff/Math.SQRT2+EPS) continue;
                const ring=[];
                for (const n of nearby) {
                    spend();
                    const diff=norm(sub(n.xy,xy))-r;
                    if (diff < -EPS) {ring.length=0;break;}
                    if (Math.abs(diff)<=EPS) ring.push(n);
                }
                if (ring.length!==2 && ring.length!==3) continue;
                const vertices=[[0,0],...ring.map(s=>s.xy)];
                const angle=([vx,vy])=>Math.atan2(vy-xy[1],vx-xy[0]);
                vertices.sort((a,b)=>angle(a)-angle(b));
                // The circumcenter must lie strictly inside the triangle or
                // quadrilateral; disallow surface holes spanning large gaps.
                if (vertices.every((v,j)=>{
                    const next=vertices[(j+1)%vertices.length];
                    const turn=angle(next)-angle(v)+(j+1===vertices.length ? 2*Math.PI : 0);
                    return turn<Math.PI-EPS && norm(sub(next,v))<=cutoff+EPS;
                })) register('hollow',xy,ring);
            }
        }
    }
    sites.sort((x,y)=>kinds.indexOf(x.kind)-kinds.indexOf(y.kind) || x.uv[0]-y.uv[0] || x.uv[1]-y.uv[1]);
    return {sites,normal,axis,tangent,origin,span,hi,gap,surfaceAtoms:surface.length,cutoff,layer};
}

// One rigid adsorbate species per run. Carbon anchors both templates;
// CHO is a planar, 120-degree starting geometry, not a relaxed bond model.
function place(sites,options,plane,ids,masked) {
    const {adsorbate,tilt,azimuth,height}=options, {axis,tangent,normal}=plane;
    const lateral=add(scale(axis,Math.cos(azimuth*RAD)),scale(tangent,Math.sin(azimuth*RAD)));
    const direction=angle=>add(scale(normal,Math.cos(angle*RAD)),scale(lateral,Math.sin(angle*RAD)));
    const model=[], isCO=adsorbate==='CO';
    for (const site of sites) {
        const anchor=add(site.point,scale(normal,height));
        const append=(element,position)=>model.push({id:ids[model.length],element,position,...(masked && {movable:[true,true,true]})});
        append('C',anchor);
        append('O',add(anchor,scale(direction(tilt),isCO ? 1.15 : 1.22)));
        if (!isCO) append('H',add(anchor,scale(direction(tilt-120),1.10)));
    }
    return model;
}

function checkGeometry(source,plane,added,perMolecule,solve,images) {
    let closest=Infinity, budget=20000;
    const clashes=[], warnings=[];
    const spend=()=>{if (--budget<0) throw Error('周期短接触检查超限，请检查晶胞和覆盖度。');};
    function check(a,b,image,limit) {
        if (image.length<limit) clashes.push({ids:[a.id,b.id],distance:image.length,limit,shift:image.shift});
    }
    for (const [i,a] of added.entries()) {
        for (const b of source.atoms) {
            const image=checkedImage(solve,sub(b.position,a.position));
            closest=Math.min(closest,image.length);
            check(a,b,image,.72*(radius(a)+radius(b)));
        }
        for (let j=0;j<=i;j++) {
            const b=added[j], delta=sub(b.position,a.position);
            const limit=.85*(radius(a)+radius(b));
            if (Math.floor(i/perMolecule)!==Math.floor(j/perMolecule)) {
                check(a,b,checkedImage(solve,delta),limit);
            } else {
                // Ignore intramolecular bonds, never their periodic replicas.
                images(delta,limit,image=>{if (image.shift.some(Boolean)) check(a,b,image,limit);},spend);
            }
        }
    }
    const top=Math.max(...added.map(a=>dot(sub(a.position,plane.origin),plane.normal)));
    const remainingGap=plane.gap-Math.max(0,top-plane.hi);
    if (!source.pbc[2] && top>plane.span+EPS) warnings.push('超出非周期 c 上边界，请在上方增加真空。');
    if (remainingGap<1.5) warnings.push('放置后 c 法向间隔不足 1.5 Å，请增加真空。');
    return {closest,remainingGap,clashes,warnings,blocked:Boolean(clashes.length || warnings.length)};
}

function values(list,lo,hi,name,integer=false) {
    if (!Array.isArray(list) || !list.length || list.length>8) throw Error(name+'请填写 1 至 8 项。');
    return [...new Set(list.map(v=>range(v,lo,hi,name,integer)))];
}

// Greedy farthest-site sampling, restricted to one type and a fixed seed.
// It is intentionally not a combinatorial coverage or symmetry enumeration.
function* patterns(groups,counts,solve,hostIds) {
    const seen=new Set();
    for (let row=0;row<Math.max(...groups.map(g=>g.length));row++) {
        const rowPlans=[];
        for (const group of groups) {
            const seed=group[row];
            if (!seed || !hostIds.every(id=>seed.support.some(s=>String(s.id)===id))) continue;
            const chosen=[seed], distances=group.map(()=>Infinity);
            const max=Math.max(...counts.filter(n=>n<=group.length));
            for (let n=1;n<=max;n++) {
                if (counts.includes(n)) {
                    const key=chosen.map(s=>s.serial).sort((a,b)=>a-b).join(',');
                    if (!seen.has(key)) {seen.add(key);rowPlans.push(chosen.slice());}
                }
                if (n===max) break;
                let far=-1, next;
                for (const [i,s] of group.entries()) {
                    if (chosen.includes(s)) continue;
                    const d=checkedImage(solve,sub(s.point,chosen.at(-1).point)).length;
                    distances[i]=Math.min(distances[i],d);
                    if (distances[i]>far+EPS) {far=distances[i];next=s;}
                }
                chosen.push(next);
            }
        }
        yield rowPlans;
    }
}

// Enumeration and recipe replay must use identical atom allocation, masks,
// molecular geometry and periodic contact checks.
function candidateBuilder(source,plane,adsorbate,height,maxCount,reservedIds) {
    const perMolecule=adsorbate==='CO' ? 2 : 3, masked=source.atoms.some(a=>a.movable!=null);
    const taken=new Set([...source.atoms.map(a=>a.id),...reservedIds].map(String)), ids=[];
    for (let n=source.atoms.length+1;ids.length<maxCount*perMolecule;n++) if (!taken.has(String(n))) ids.push(n);
    // Treat c as periodic for conservative checks even for nonperiodic slabs:
    // POSCAR will repeat these models on all three axes.
    const solve=nearestImageSolver(source.cell,periodic), images=imagesWithinSolver(source.cell,periodic);
    return (sites,pose)=>{
        const added=place(sites,{...pose,adsorbate,height},plane,ids,masked);
        const review=checkGeometry(source,plane,added,perMolecule,solve,images);
        return {sites,added,height,...pose,coverage:sites.length/plane.surfaceAtoms,...review};
    };
}

// Keep this state out of the candidate, JSON and export manifest. A panel
// normally replaces a frame on edit, but also reject an in-place change
// between generating a pose and transferring it into a recipe.
const generatedSources=new WeakMap();
const sourceState=frame=>JSON.stringify([frame.cell,frame.origin,frame.pbc,frame.pbcKnown,frame.units,
    frame.atoms.map(a=>[a.id,a.element,a.position,a.movable])]);
export async function generateAdsorption(source,{adsorbate='CO',site='all',height=1.85,tilts=[0],azimuths=[0],counts=[1],
    layer=.35,cutoff=3.4,limit=48,reservedIds=[],hostId='',signal}={}) {
    signal?.throwIfAborted();
    if (!['CO','CHO'].includes(adsorbate) || !['all',...kinds].includes(site)) throw Error('请选择支持的吸附物和位点。');
    range(height,.1,8,'锚点高度 (Å)');range(limit,1,100,'构型上限',true);
    counts=values(counts,1,8,'每胞分子数',true);
    const rotations=values(azimuths,0,359.999999,'方位角');
    const poses=values(tilts,0,90,'倾角').flatMap(tilt=>(adsorbate==='CO' && !tilt ? [rotations[0]] : rotations).map(azimuth=>({tilt,azimuth})));
    const hostIds=[...new Set(String(hostId).trim().split(/[\s,，;；]+/).filter(Boolean))];
    if (hostIds.length>4) throw Error('请指定最多 4 个顶层支撑原子 ID。');
    const plane=adsorptionSites(source,{layer,cutoff});
    const before=sourceState(source);
    const groups=kinds.filter(k=>site==='all' || site===k).map(k=>plane.sites.filter(s=>s.kind===k));
    plane.sites.forEach((s,i)=>s.serial=i+1);
    if (!groups.some(g=>g.length)) throw Error('未找到该类位点。请检查顶层厚度和邻接截断。');
    if (counts.some(n=>!groups.some(g=>g.length>=n))) throw Error('每胞分子数超过可用同类位点数。请减小数量或先扩胞。');
    const perMolecule=adsorbate==='CO' ? 2 : 3;
    const build=candidateBuilder(source,plane,adsorbate,height,Math.max(...counts),reservedIds);
    const candidates=[], lateralSolve=nearestImageSolver(source.cell,lateral);
    let truncated=false, nextYield=performance.now()+16, budget=400000;
    scan: for (const subset of patterns(groups,counts,lateralSolve,hostIds)) {
        for (const pose of poses) for (const sites of subset) {
            signal?.throwIfAborted();
            budget-=sites.length*perMolecule*source.atoms.length;
            if (candidates.length>=limit || budget<0) {truncated=true;break scan;}
            candidates.push(build(sites,pose));
            if (performance.now()>=nextYield) {await pause();nextYield=performance.now()+16;}
        }
    }
    signal?.throwIfAborted();
    if (!candidates.length) throw Error('未找到包含该支撑原子 ID 且满足数量要求的位点，请检查顶层与位点类型。');
    const result={source,adsorbate,plane,candidates,truncated};
    generatedSources.set(result,before);
    return result;
}

export function adsorptionFrame(run,index) {
    const {source,candidates}=run, candidate=candidates[index];
    if (!candidate || candidate.blocked) throw Error('构型不存在或存在短接触/边界冲突，不能应用或导出。');
    return {...source,speciesChanged:true,atoms:[...source.atoms,...candidate.added],
        ...(source.slab && {slab:{...source.slab,vacuum:candidate.remainingGap}})};
}

// A site number is a presentation detail: enumeration order, a seed
// filter, and the farthest-site heuristic can all change it. Bind *each*
// selected molecule to the actual support atoms and their periodic images.
function siteRecord(site,atoms) {
    return {uv:[...site.uv],support:site.support.map(({id,shift})=>({
        id,element:atoms.get(id)?.element,shift:[...shift]
    }))};
}
const surfaceBasis=(source,plane)=>[...source.cell.slice(0,2),plane.normal].map(v=>[...v]);
export function adsorptionBinding(run,index) {
    adsorptionFrame(run,index); // Refuse a blocked or missing candidate.
    if (generatedSources.has(run) && generatedSources.get(run)!==sourceState(run.source))
        throw Error('吸附预览已变化，请重新生成并选择构型。');
    const {source,plane}=run, {tilt,azimuth,sites}=run.candidates[index];
    const atoms=new Map(source.atoms.map(a=>[a.id,a]));
    return {tilt,azimuth,count:sites.length,layer:plane.layer,cutoff:plane.cutoff,
        surface:surfaceBasis(source,plane),sites:sites.map(s=>siteRecord(s,atoms))};
}

// The recipe parser checks the closed binding schema and numeric limits.
// Never use imported Cartesian positions, candidate ordinals or trust a
// previously recorded clash flag. Re-enumerate on the actual intermediate
// slab, independently of the original candidate list's truncation limit.
export function replayBoundAdsorption(source,{adsorbate,site,height,binding},reservedIds,signal) {
    signal?.throwIfAborted();
    const {layer,cutoff,surface,sites,tilt,azimuth,count}=binding;
    range(count,1,8,'每胞分子数',true);
    if (sites.length!==count) throw Error('吸附位点绑定与每胞分子数不符。');
    const plane=adsorptionSites(source,{layer,cutoff});
    const same=(a,b)=>a.every((x,i)=>Math.abs(x-b[i])<=1e-7);
    if (!surfaceBasis(source,plane).every((v,i)=>same(v,surface[i])))
        throw Error('吸附面的面内晶格或法向已变。请恢复原表面，或在吸附构型中重新生成并带入。');
    const atoms=new Map(source.atoms.map(a=>[a.id,a]));
    const pool=plane.sites.filter(s=>s.kind===site);
    const chosen=[];
    for (const [i,expected] of sites.entries()) {
        const found=pool.filter(s=>same(s.uv,expected.uv) && s.support.length===expected.support.length &&
            expected.support.every(host=>atoms.get(host.id)?.element===host.element &&
                s.support.some(a=>a.id===host.id && a.shift.every((n,j)=>n===host.shift[j]))));
        if (found.length!==1 || chosen.includes(found[0]))
            throw Error('吸附位点 '+(i+1)+' 的支撑 ID / 元素 / 周期像或面内位置不匹配。请恢复原表面，或在吸附构型中重新生成并带入。');
        chosen.push(found[0]);
    }
    const build=candidateBuilder(source,plane,adsorbate,height,count,reservedIds);
    const target=build(chosen,{tilt,azimuth});
    if (target.blocked)
        throw Error('绑定的吸附构型存在短接触或边界冲突。请调整高度、真空或重新生成，未替换位点。');
    return {source,adsorbate,plane,candidates:[target]};
}

export const needsPoscarReview=frame=>!frame.pbc[2] || Boolean(frame.origin?.some(n=>Math.abs(n)>1e-10));

export async function packAdsorptions(run,indices,{format='poscar',constraintBasis,precision,signal,confirmPeriodic=false}={}) {
    if (!['poscar','extxyz'].includes(format) || !indices?.length || indices.length>100 ||
        indices.some(i=>!Number.isSafeInteger(i)) || new Set(indices).size!==indices.length) throw Error('请选择有效构型及导出格式。');
    const {adsorbate,plane}=run, files=[], warnings=new Set(), models=[], encoder=new TextEncoder();
    const convert=format==='poscar' && needsPoscarReview(run.source);
    if (convert && confirmPeriodic!==true) throw Error('请先确认仅在 POSCAR 导出副本中启用三维周期并平移至零原点，或选用 ExtXYZ。');
    const outputTranslation=convert ? scale(plane.origin,-1) : [0,0,0];
    if (convert) warnings.add('仅 POSCAR 导出副本使用三维周期、零原点，清单坐标为原始坐标；导出时加上 outputTranslation。');
    let bytes=0, nextYield=performance.now()+16;
    function addFile(name,text) {
        bytes+=encoder.encode(text).length;
        if (bytes>24*1024*1024) throw Error('构型包超过 24 MiB，请分批勾选。');
        files.push({name,text});
    }
    for (const index of indices) {
        signal?.throwIfAborted();
        let frame=adsorptionFrame(run,index);
        if (convert) frame={...frame,origin:[0,0,0],pbc:[...periodic],
            atoms:frame.atoms.map(a=>({...a,position:add(a.position,outputTranslation)}))};
        const {text,warnings:notes}=exportStructure(frame,format,{constraintBasis,precision});
        for (const warning of notes) warnings.add(warning);
        const item=run.candidates[index];
        const file=String(index+1).padStart(3,'0')+'-'+item.sites[0].kind+'/'+(format==='poscar' ? 'POSCAR' : 'structure.extxyz');
        addFile(file,text);
        const order=format==='poscar' ? [...new Set(frame.atoms.map(a=>a.element))].flatMap(e=>frame.atoms.filter(a=>a.element===e)) : frame.atoms;
        models.push({file,...item,outputAtomIds:order.map(a=>a.id)});
        if (performance.now()>=nextYield) {await pause();nextYield=performance.now()+16;}
    }
    signal?.throwIfAborted();
    addFile('manifest.json',JSON.stringify({adsorbate,surfaceAtoms:plane.surfaceAtoms,normal:plane.normal,layer:plane.layer,
        cutoff:plane.cutoff,units:'angstrom',angles:'degrees',coverage:'molecules per top-layer atom',sourcePbc:run.source.pbc,
        outputPbc:format==='poscar' ? periodic : run.source.pbc,outputTranslation,
        note:'Unrelaxed geometric seeds only; no energies. Check vacuum, constraints, species and POTCAR order. Contacts checked with 3D PBC.',
        warnings:[...warnings],models},null,2)+'\n');
    const buffer=await batchArchive(files).arrayBuffer();
    signal?.throwIfAborted();
    return {name:adsorbate+'-adsorption.zip',bytes:buffer};
}
