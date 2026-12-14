// Initial geometry only. The input slab, simulation cell and constraints stay fixed.
// Masses are in u, Cartesian lengths in Å. No charge or force-field assignment.
import {coordinateTransform,knownPeriodicAxes} from './geometry-edit.mjs';
import {add,sub,norm,dot,cross,imagesWithinSolver,nearestImageSolver,isAngstrom} from './periodic-distance.mjs';
import {normalizeElementSymbol} from './md.mjs';
import {atomicWeight} from './atomic-weights.mjs';

const OH=.9572, HOH=104.52, NA=6.02214076e23;
const scale=(p,s)=>p.map(v=>v*s);
const unit=p=>scale(p,1/norm(p));
const validPoint=v=>Array.isArray(v) && v.length===3 && v.every(n=>Number.isFinite(n) && Math.abs(n)<=1e7);
const zero=[0,0,0], periodic=[true,true,true], tau=2*Math.PI;
const limits={
    O:{O:2.35,H:1.4,Na:2.2,Cl:2.75,slab:2},
    H:{O:1.4,H:1.1,Na:1.7,Cl:1.7,slab:1.3},
    Na:{O:2.2,H:1.7,Na:2.6,Cl:2.6,slab:2},
    Cl:{O:2.75,H:1.7,Na:2.6,Cl:2.6,slab:2}
};
const waterMass=2*atomicWeight.get('H')+atomicWeight.get('O');
const saltMass=atomicWeight.get('Na')+atomicWeight.get('Cl');

// Mulberry32: zero is a real seed. No ambient random state.
function generator(seed) {
    return ()=>{
        seed=(seed+0x6D2B79F5)>>>0;
        let x=Math.imul(seed^(seed>>>15),seed|1);
        x^=x+Math.imul(x^(x>>>7),x|61);
        return ((x^(x>>>14))>>>0)/4294967296;
    };
}

function slab(frame,opts) {
    const {confirmSlab,thickness,gap,tr}=opts;
    const fail=(zh,en)=>{throw Error(tr(zh,en));};
    if (confirmSlab!==true)
        fail('请确认基底为中性、未跨 c 边界的独立平面 slab。','Confirm a neutral, planar, isolated slab not crossing the c boundary.');
    if (!isAngstrom(frame) || !frame?.cell || !knownPeriodicAxes(frame).slice(0,2).every(Boolean) ||
        !Array.isArray(frame.pbc) || frame.pbc.length!==3 || typeof frame.pbc[2]!=='boolean' ||
        (frame.pbcKnown!=null && (!Array.isArray(frame.pbcKnown) || frame.pbcKnown.length!==3 || ![0,1,2].every(i=>frame.pbcKnown[i]===true))))
        fail('需要 Å 单位、a/b 周期且 c 边界已知的晶胞。','Use Å, periodic a and b, and a known c boundary.');
    if (!Array.isArray(frame.atoms) || !frame.atoms.length || frame.atoms.length>2500)
        fail('基底需有 1 至 2500 个原子。','The slab must contain 1 to 2500 atoms.');
    if (frame.lammps || frame.lammpsBonds || frame.pdbBonds || frame.fileBonds || frame.lammpsBondIssue || frame.bonds || frame.topology || frame.pdb ||
        frame.cp2k || frame.charge!=null || frame.netCharge!=null || frame.waterLayer || frame.coordinateKind==='image')
        fail('不支持带拓扑、荷电信息或已有水层的输入。请使用纯几何基底。','Use a geometry-only slab without topology, charge metadata or a previous water layer.');
    const origin=frame.origin ?? zero, transform=coordinateTransform(frame.cell,origin);
    const [a,b,c]=frame.cell, normal=unit(cross(a,b)), height=dot(c,normal), area=norm(cross(a,b));
    if (!validPoint(origin) || !(height>0) || Math.max(...frame.cell.map(norm))>1e5 ||
        norm(sub(c,scale(normal,height)))>1e-9*height || area<1e-5*norm(a)*norm(b))
        fail('需要右手晶胞，c 垂直于 a-b 表面。','Use a right-handed cell with c normal to the a-b plane.');
    const ids=new Set(), z=[];
    for (const atom of frame.atoms) {
        if (!validPoint(atom.position) || !atom.element || normalizeElementSymbol(atom.element)!==atom.element ||
            !(Number.isSafeInteger(atom.id) || (typeof atom.id==='string' && atom.id.trim())) || ids.has(String(atom.id)))
            fail('基底需含明确元素、有效坐标和唯一原子 ID。','Use resolved elements, finite positions and unique atom IDs.');
        if (atom.imageFlags || atom.unwrappedPosition || atom.pdb || atom.molecule!=null || atom.charge!=null ||
            atom.velocity || atom.force || atom.type!=null || atom.bonds || atom.moleculeId!=null)
            fail('请先转换为不含电荷、原子类型、拓扑或轨迹属性的纯几何结构。','Remove charge, atom-type, topology or trajectory metadata first.');
        if (atom.occupancy!=null && (!Number.isFinite(atom.occupancy) || Math.abs(atom.occupancy-1)>1e-8))
            fail('不支持部分占位，请先构建有序结构。','Order partially occupied sites before adding water.');
        if (atom.movable!==undefined && (!Array.isArray(atom.movable) || atom.movable.length!==3 ||
            atom.movable.some(flag=>typeof flag!=='boolean')))
            fail('基底约束标记无效。','Invalid slab constraint flags.');
        ids.add(String(atom.id));
        z.push(dot(sub(atom.position,origin),normal));
    }
    z.sort((x,y)=>x-y);
    const bottom=z[0], top=z.at(-1), low=top+gap, high=low+thickness;
    const outer=height-top+bottom;
    if (bottom< -1e-6 || top>height+1e-6 || z.some((v,i)=>i && v-z[i-1]>=outer-1e-6))
        fail('未识别独立、未跨界的基底。请先将 slab 沿 c 居中。','No distinct outer vacuum. Center the unsplit slab along c first.');
    if (high>height+1e-7 || high+2>height+bottom+1e-7)
        fail('请增大 +c 侧真空：至少 '+(gap+thickness).toFixed(2)+' Å，并与下一周期基底相隔至少 2 Å。',
             'Increase +c vacuum to at least '+(gap+thickness).toFixed(2)+' Å and leave 2 Å before the next slab image.');
    // Any nonzero translation >=2.7 also bounds same-molecule image contacts:
    // H–H >=2.7−1.515, O–H >=2.7−0.958 and O–O >=2.7. This includes
    // non-obvious short integer combinations of skew surface vectors.
    let budget=512;
    imagesWithinSolver(frame.cell,periodic)(zero,2.7,({shift,length})=>{
        if (shift.some(Boolean) && length<2.7-1e-8)
            fail('周期重复距离小于 2.7 Å。请先扩胞。','Periodic repeat below 2.7 Å. Build a larger supercell first.');
    },()=>{if (--budget<0) fail('晶胞过小。','Cell repeats are too short.');});
    return {ids,origin,normal,height,area,bottom,top,low,high,transform,x:unit(a),y:cross(normal,unit(a))};
}

// Uniform direction for the bisector, then a random rotation around it.
// Keep whole molecules intact across lateral cell boundaries, not atom-wrapped.
function waterOffsets({x,y,normal},rand) {
    const z=2*rand()-1, r=Math.sqrt(1-z*z), phi=tau*rand(), spin=tau*rand();
    const radial=add(scale(x,Math.cos(phi)),scale(y,Math.sin(phi)));
    const tangent=cross(normal,radial);
    const axis=add(scale(radial,r),scale(normal,z));
    const side=add(scale(tangent,Math.cos(spin)),scale(cross(axis,tangent),Math.sin(spin)));
    const halfAngle=HOH*Math.PI/360;
    const along=scale(axis,OH*Math.cos(halfAngle)), across=scale(side,OH*Math.sin(halfAngle));
    return [zero,add(along,across),sub(along,across)];
}

// Screen against the substrate and all previously accepted molecules and ions.
// Check c as well even for a nonperiodic slab, since POSCAR repeats all axes.
function contactScreen(frame,box,tr) {
    const solve=nearestImageSolver(frame.cell,periodic), reach=box.transform.fractionalReach(1);
    const entry=(atom,kind)=>({atom,kind,f:box.transform.toFractional(atom.position)});
    const accepted=frame.atoms.map(atom=>entry(atom,'slab'));
    let closest=null, candidates=0, evaluations=0;
    function stop() {
        throw Error(tr('已达到距离检查上限。请减少分子数或调低密度。','Contact budget reached. Use fewer molecules or a lower density.'));
    }
    return {
        get closest(){return closest;},
        accept(group) {
            const incoming=group.map(atom=>entry(atom,atom.element));
            let best=closest;
            for (const a of incoming) {
                other: for (const b of accepted) {
                    if (++candidates>4_000_000) stop();
                    const cutoff=limits[a.kind][b.kind], bound=Math.max(cutoff,best?.distanceA ?? Infinity);
                    // Reciprocal-plane separation is a lower bound even in an
                    // oblique cell. Only the exact solver makes close decisions.
                    for (let i=0;i<3;i++) {
                        const d=a.f[i]-b.f[i];
                        if (Math.abs(d-Math.round(d))>bound*reach[i]+1e-7) continue other;
                    }
                    if (++evaluations>120000) stop();
                    const image=solve(sub(b.atom.position,a.atom.position));
                    if (!image) throw Error(tr('周期距离无法可靠计算。','Unable to resolve periodic distances.'));
                    if (image.length<cutoff) return false;
                    if (!best || image.length<best.distanceA) best={
                        ids:[a.atom.id,b.atom.id],shift:image.shift,distanceA:image.length,cutoffA:cutoff
                    };
                }
            }
            closest=best;
            accepted.push(...incoming);
            return true;
        }
    };
}

export function estimateWaterLayer(areaA2,thickness,waterCount,saltPairs) {
    const volumeA3=thickness*areaA2, massU=waterMass*waterCount+saltMass*saltPairs;
    return {volumeA3,massU,massG:massU/NA,densityGcm3:massU*1e24/(NA*volumeA3),
        waterDensityGcm3:waterMass*waterCount*1e24/(NA*volumeA3),saltMolPerL:saltPairs*1e27/(NA*volumeA3)};
}

function validateLayerDimensions(thickness,gap,tr) {
    if (!Number.isFinite(thickness) || thickness<2 || thickness>50 || !Number.isFinite(gap) || gap<1.5 || gap>20)
        throw Error(tr('层厚需为 2–50 Å，表面间隔需为 1.5–20 Å。','Layer thickness must be 2–50 Å and surface gap 1.5–20 Å.'));
}

// Undo only floating point roundoff from the forward calculation. In
// particular, a tiny positive salt target is not an exact zero-pair request.
function neighbors(value) {
    const nearest=Math.round(value);
    if (nearest>0 && Math.abs(value-nearest)<=32*Number.EPSILON*Math.abs(value)) return [nearest];
    return [...new Set([Math.floor(value),Math.ceil(value)])];
}

// Invert the same added-mass convention as estimateWaterLayer. After choosing
// each adjacent integer pair count, solve for the remaining *water* mass.
// This is not a packing calculation. Only buildWaterLayer may place atoms.
export function waterLayerCandidates(source,{confirmSlab=false,thickness,gap=2.4,
    targetDensity,targetSalt,tr=zh=>zh}={}) {
    validateLayerDimensions(thickness,gap,tr);
    if (!(Number.isFinite(targetDensity) && targetDensity>0 && targetDensity<=1.6))
        throw Error(tr('目标名义密度须大于 0 且不超过 1.6 g/cm³。','Target nominal density must be above 0 and at most 1.6 g/cm³.'));
    if (!Number.isFinite(targetSalt) || targetSalt<0)
        throw Error(tr('目标 NaCl 浓度须为非负有限数（mol/L）。','Enter a finite nonnegative NaCl concentration (mol/L).'));
    if (targetSalt*saltMass/1000>=targetDensity)
        throw Error(tr('按目标浓度，仅盐的质量已达到或超过目标总质量，没有水的余量。请降低浓度或提高目标密度。',
            'Salt alone meets or exceeds the target mass, leaving no room for water. Lower the concentration or increase the density.'));
    const {area,height,top,bottom}=slab(source,{confirmSlab,thickness,gap,tr});
    const oneWater=estimateWaterLayer(area,thickness,1,0),onePair=estimateWaterLayer(area,thickness,0,1);
    const volumeA3=oneWater.volumeA3,stepMolPerL=onePair.saltMolPerL;
    const desiredPairs=targetSalt/stepMolPerL;
    const candidates=[],rejected=new Set();
    for (const saltPairs of neighbors(desiredPairs)) {
        if (saltPairs>16) {rejected.add('pairLimit');continue;}
        const remainingMass=targetDensity*volumeA3*NA/1e24-saltPairs*saltMass;
        const waters=remainingMass/waterMass;
        // When rounding the salt count up leaves less than one water, keep
        // only the minimum legal composition, and show the overshoot.
        if (waters<1-1e-12) rejected.add('waterMinimum');
        for (const waterCount of neighbors(Math.max(1,waters))) {
            if (waterCount>128) {rejected.add('waterLimit');continue;}
            const actual=estimateWaterLayer(area,thickness,waterCount,saltPairs);
            if (actual.densityGcm3>1.6) {rejected.add('densityCap');continue;}
            const densityDeltaGcm3=actual.densityGcm3-targetDensity;
            const saltDeltaMolPerL=actual.saltMolPerL-targetSalt;
            candidates.push({waterCount,saltPairs,...actual,densityDeltaGcm3,saltDeltaMolPerL});
        }
    }
    const near=(actual,target)=>Math.abs(actual-target)<=32*Number.EPSILON*Math.max(actual,target);
    const concentrationExact=candidates.some(c=>near(c.saltMolPerL,targetSalt));
    const exact=candidates.some(c=>near(c.saltMolPerL,targetSalt)&&near(c.densityGcm3,targetDensity));
    const maxThicknessA=Math.min(50,height-top-gap,height+bottom-gap-2);
    const singlePairVolumeA3=targetSalt>0?1e27/(NA*targetSalt):null;
    return {targetDensity,targetSalt,areaA2:area,volumeA3,stepMolPerL,desiredPairs,maxThicknessA,
        singlePairVolumeA3,singlePairThicknessA:singlePairVolumeA3==null?null:singlePairVolumeA3/area,
        candidates,rejected:[...rejected],concentrationExact,exact};
}

export function buildWaterLayer(source,{confirmSlab=false,waterCount=8,saltPairs=0,seed=42,thickness=6,gap=2.4,
    reservedIds=[],tr=zh=>zh}={}) {
    if (!Number.isInteger(waterCount) || waterCount<1 || waterCount>128 ||
        !Number.isInteger(saltPairs) || saltPairs<0 || saltPairs>16)
        throw Error(tr('水分子数为 1–128，NaCl 对数为 0–16，均须为整数。','Use 1–128 waters and 0–16 NaCl pairs; integers only.'));
    if (!Number.isInteger(seed) || seed<0 || seed>4294967295)
        throw Error(tr('随机种子须为 0–4294967295 的整数。','The seed must be an integer from 0 to 4294967295.'));
    validateLayerDimensions(thickness,gap,tr);
    const box=slab(source,{confirmSlab,thickness,gap,tr});
    const {ids,origin,normal,height,area,bottom,top,low,high,transform}=box;
    const {volumeA3,...metrics}=estimateWaterLayer(area,thickness,waterCount,saltPairs);
    if (metrics.densityGcm3>1.6)
        throw Error(tr('名义密度超过 1.6 g/cm³ 建模上限。请减少水或盐，或增大层体积。',
            'Nominal density exceeds the 1.6 g/cm³ builder cap. Remove water or salt, or enlarge the layer volume.'));
    for (const id of reservedIds) ids.add(String(id));
    let nextId=source.atoms.length+1, attempts=0, highest=top;
    const added=[], placements=[], rand=generator(seed), screen=contactScreen(source,box,tr);
    function place(species) {
        const elements=species==='H2O' ? ['O','H','H'] : [species];
        const groupIds=elements.map(()=>{
            while (ids.has(String(nextId))) nextId++;
            return nextId++;
        });
        for (let trial=0;trial<320;trial++) {
            attempts++;
            const offsets=species==='H2O' ? waterOffsets(box,rand) : [zero];
            const heights=offsets.map(v=>dot(v,normal));
            const start=low-Math.min(...heights), end=high-Math.max(...heights);
            const h=start+rand()*(end-start), center=transform.toCartesian([rand(),rand(),h/height]);
            const group=offsets.map((v,i)=>({element:elements[i],id:groupIds[i],position:add(center,v)}));
            if (!screen.accept(group)) continue;
            highest=Math.max(highest,h+Math.max(...heights));
            added.push(...group);
            placements.push({species,ids:groupIds,positionsA:group.map(a=>a.position.slice())});
            return;
        }
        throw Error(tr('空间过密，未能完整放置。请减少分子数、增大层体积或更换种子；未应用任何部分结果。',
            'Packing failed; no partial result applied. Reduce counts, enlarge the layer or change seed.'));
    }
    for (let n=0;n<saltPairs;n++) {place('Cl');place('Na');}
    for (let n=0;n<waterCount;n++) place('H2O');
    const settings={seed,waterCount,saltPairs,thickness,gap};
    const remainingGap=height+bottom-highest;
    // Keep provenance and constraints but do not copy energies, symmetry or
    // other stale properties. The editable model owns all of its arrays.
    const frame={atoms:[...structuredClone(source.atoms),...added],speciesChanged:true,waterLayer:{...settings}};
    for (const key of ['cell','origin','pbc','pbcKnown','units','title','warnings','losses','slab','interfaceMatch','constraintBasis'])
        if (source[key]!==undefined) frame[key]=structuredClone(source[key]);
    if (frame.slab) frame.slab.vacuum=remainingGap;
    const report={
        schema:'mathpc.water-layer.v1',...settings,seedGenerator:'mulberry32',attempts,
        model:'Initial geometry only; not equilibrated. No charges, force field or simulation topology assigned.',
        assumptions:'User-confirmed neutral slab. Equal counts of Na and Cl; formal added net charge 0. No electrical neutrality check on input.',
        counts:{slabAtoms:source.atoms.length,water:waterCount,Na:saltPairs,Cl:saltPairs,addedAtoms:added.length},
        geometry:{OH_A:OH,HOH_deg:HOH,orientation:'random; whole molecules can cross a/b faces'},
        box:{cellA:source.cell.map(row=>row.slice()),originA:origin.slice(),pbc:source.pbc.slice(),normal,
            slabRangeA:[bottom,top],layerRangeA:[low,high],areaA2:area,volumeA3,remainingGapA:remainingGap},
        ...metrics,
        densityBasis:'Added species only, divided by the defined layer volume (area × thickness); nominal, not bulk density.',
        screen:{pbc:periodic.slice(),minimumRepeatA:2.7,cutoffsA:structuredClone(limits),closest:screen.closest,
            scope:'Added to slab and between distinct added groups; same-group periodic copies bounded by the minimum repeat.'},
        placements
    };
    return {frame,report};
}
