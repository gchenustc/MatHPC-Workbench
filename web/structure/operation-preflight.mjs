import {knownPeriodicAxes,coordinateTransform} from './geometry-edit.mjs';
import {isAngstrom} from './periodic-distance.mjs';
import {nonUnitOccupancy} from './site-occupancy.mjs';
import {researchUI} from './research-ui.mjs';

// Fast metadata check only. No contact search, model conversion or writer call.
// The worker/writer still enforces its full rules, including precision and topology.
export function operationPreflight(frame,{target,threeD,periodic,includeCell=true,includeFixed=true,scaled=false}={}) {
    const errors=[],warnings=[],report={errors,warnings};
    const add=(required,code,zh,en)=>(required?errors:warnings).push({code,zh,en});
    if(!frame?.atoms?.length)return report;
    const defect=target==='vacancy'||target==='substitution', model=defect||target==='standard';
    const vasp=target==='vasp-input', cp=target==='cp2k-input', fragment=target==='cp2k';
    const crystal=target==='poscar'||target==='cif', data=target==='lammps-data';
    const xyz=target==='xyz'||target==='extxyz';
    const n=frame.atoms.length;
    let unknown=0,partial=0,missing=0,fixed=0;
    for(const atom of frame.atoms){
        if(nonUnitOccupancy(atom)){
            if(Number.isFinite(atom.occupancy))partial++;else unknown++;
        }
        if(!atom.element||atom.element==='X')missing++;
        if(atom.movable?.includes(false))fixed++;
    }
    if(unknown||partial){
        const counts=[unknown&&unknown+' 个位点未知',partial&&partial+' 个位点部分占位'].filter(Boolean).join('、');
        const summary=[unknown&&unknown+' unknown',partial&&partial+' partial'].filter(Boolean).join(', ');
        if(xyz)add(false,'occupancy','占有率：'+counts+'。导出会丢失占有率，仅供查看几何。',
            'Occupancy: '+summary+'. Export discards occupancy. Geometry only.');
        else if(target==='pdb'&&!unknown)add(false,'occupancy','PDB 保留部分占位（'+partial+' 个），请复核精度。',
            'PDB preserves partial occupancy ('+partial+'). Check rounding.');
        else add(true,'occupancy','占有率：'+counts+'。请核对源文件，'+(target==='pdb'?'补齐未知值。':'先构建满占位有序结构。'),
            'Occupancy: '+summary+'. Check the source and '+(target==='pdb'?'resolve unknown values.':'build an ordered, fully occupied structure.'));
    }
    if(model||vasp ? !isAngstrom(frame) : frame.units!=='angstrom'){
        const required=model||vasp||(!(data&&frame.lammps)&&Boolean(frame.units||frame.lammps&&!cp));
        add(required,'units','请核对长度单位'+(data&&frame.lammps?'与原始数据是否一致。':'并确认坐标以 Å 表示。'),
            data&&frame.lammps?'Verify the original length units.':'Verify length units and confirm coordinates in Å.');
    }
    const axes=[0,1,2], names=indices=>indices.map(i=>'XYZ'[i]).join(', ');
    const unconfirmed=axes.filter(i=>frame.pbcKnown||frame.lammps ? frame.pbcKnown?.[i]!==true : typeof frame.pbc?.[i]!=='boolean');
    const needsCell=model||vasp||crystal||data||fragment&&(scaled||fixed&&includeFixed)||
        (frame.lammps&&!cp&&target!=='xyz'&&frame.pbc?.some(Boolean));
    if(!frame.cell&&(needsCell||cp))add(needsCell,'cell',cp?'未提供晶胞，请复核新模拟盒尺寸。':'请补充有效晶胞或模拟盒。',
        cp?'No source cell. Review the generated box dimensions.':'Provide a valid cell or simulation box.');
    if(frame.cell&&needsCell){
        try{coordinateTransform(frame.cell,frame.origin);}
        catch{add(true,'cell','请检查晶胞向量与原点。','Check the lattice vectors and origin.');}
    }
    if(model||vasp||crystal){
        const flags=knownPeriodicAxes(frame);
        const missingAxes=names(axes.filter(i=>!flags[i]));
        if(missingAxes){
            const blocked=model||vasp&&!threeD||crystal&&Boolean(frame.pbc?.length===3||frame.pbcKnown||frame.lammps);
            const message=vasp?(threeD?['已选三维周期，请复核真空层。','3D selected. Verify vacuum spacing.']:
                ['请核对真空层后确认三维周期。','Check the vacuum before enabling 3D periodicity.']):
                ['需要三个已确认的周期轴。','Confirmed 3D periodicity is required.'];
            add(blocked,'axes','非周期或未确认的轴：'+missingAxes+'。'+message[0],
                'Unconfirmed or nonperiodic axes: '+missingAxes+'. '+message[1]);
        }
    }else if(cp){
        if(!periodic||unconfirmed.length&&frame.cell)add(!periodic,'axes','请核对计算输入中的周期边界。','Check periodic boundaries in the input.');
    }else if(unconfirmed.length&&(frame.cell||frame.pbcKnown||frame.lammps)){
        const blocked=target!=='xyz'&&!data&&Boolean(frame.pbcKnown||frame.lammps)&&
            (!fragment||frame.lammps||frame.cell&&includeCell);
        add(blocked,'axes','请核对周期边界：'+names(unconfirmed)+'。','Check periodic boundaries: '+names(unconfirmed)+'.');
    }
    if(missing&&!data)add(true,'elements','请补齐元素映射（'+missing+' 个）。','Resolve unmapped elements ('+missing+').');
    if(model&&n>10000)add(true,'size','最多支持 10000 个原子。','Limit: 10,000 atoms.');
    if(target==='vacancy'&&n===1)add(true,'vacancy','不能移除唯一的原子。','Cannot remove the only atom.');
    if(defect&&(frame.lammps||frame.lammpsBonds?.length||frame.pdbBonds?.length||frame.bonds?.length))
        add(true,'topology','不分配 LAMMPS 类型或拓扑，请先转换结构。','Convert first. LAMMPS types and topology are not assigned.');
    if(fixed&&(model||fragment&&!includeFixed||['xyz','pdb','cif','lammps-data'].includes(target)))
        add(false,'constraints',model?'请复核对称操作后的固定轴与位点映射。':'此格式不保留固定轴。',
            model?'Review fixed axes and site mapping after symmetry operations.':'Fixed axes will be omitted.');
    return report;
}

export function mountOperationPreflight({doc,frame,options,owner}){
    const {tr,el,win}=researchUI(doc);
    const panel=el('div','swb-operation-check swb-hint');
    panel.dataset.rdtVerbatim='';
    panel.hidden=true;
    let previous,key;
    function update(){
        if(owner&&(!owner.open||owner.closest('[hidden]'))){previous=key=undefined;return;}
        const current=frame(),config=options(),next=JSON.stringify(config)+tr('zh','en');
        // Workbench edits replace the active frame. Avoid scanning the same atoms
        // on every selection change or while typing unrelated calculation options.
        if(current===previous&&key===next)return;
        previous=current;key=next;
        const {errors,warnings}=operationPreflight(current,config);
        panel.replaceChildren();
        panel.hidden=!errors.length&&!warnings.length;
        if(panel.hidden)return;
        panel.append(el('strong','',tr('算前检查','Preflight')));
        for(const [group,issues,label] of [['errors',errors,tr('必须修正','Must fix')],['warnings',warnings,tr('仅提醒','Advisory only')]]){
            if(!issues.length)continue;
            const section=el('div',group==='errors'?'swb-error':'');
            section.dataset.check=group;
            section.append(el('strong','',label+' ('+issues.length+')'));
            for(const issue of issues){
                const line=el('div','',tr(issue.zh,issue.en));
                line.dataset.issue=issue.code;
                section.append(line);
            }
            panel.append(section);
        }
    }
    owner?.addEventListener('toggle',update);
    win.addEventListener('rdt-language-change',update);
    return {panel,update,dispose(){
        owner?.removeEventListener('toggle',update);
        win.removeEventListener('rdt-language-change',update);
        previous=null;
    }};
}
