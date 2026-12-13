import {researchUI,prettyNumber as fmt,setNote} from './research-ui.mjs';
import {calculationSource} from './calculation-source.mjs';
import {readScienceFile,scienceEntries} from './science-file.mjs';
import {parseStructure,detectStructure} from './index.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {findBonds,cross,dot} from './visual/bonds.mjs';
import {inspectFrame} from './evolution-runner.mjs';
import {composition} from './phase-data.mjs';

function checkCompanion(frame,item,tr){
    if(frame.atoms.length!==item.atoms)throw Error(tr('原子数与输出记录不一致。','Atom count differs from the output.'));
    const formula=composition(frame.atoms.map(({element})=>({element,count:1})));
    if(item.formula && formula && formula!==item.formula)throw Error(tr('元素组成与输出记录不一致。','Composition differs from the output.'));
    if(frame.cell){
        const [a,b,c]=frame.cell;
        if(Math.abs(Math.abs(dot(cross(a,b),c))-item.volume)>Math.max(.05,item.volume*.001))
            throw Error(tr('晶胞体积与输出记录不一致。','Cell volume differs from the output.'));
    }
}

// Select only observed cases. Never make a fictitious geometry for a fitted pressure.
export function nearestCases(result,phase,x,view){
    const source=result.grouped.get(phase)||[];
    const coordinate=r=>view==='ev'?r.v:result.method==='eos'?result.models.get(phase).pressure(r.v):r.p;
    return [...source].sort((a,b)=>Math.abs(coordinate(a)-x)-Math.abs(coordinate(b)-x));
}

export function showPhaseDetails(doc,api,owner,cases,target){
    const {el,tr,text,dialog,btn,select,field,row,ref}=researchUI(doc);
    const {panel,main,signal}=dialog('sc-details',tr('结构与配位对照','Structure and coordination'),target,owner);
    const grid=el('div','sc-side-by-side');
    const note=(s='')=>el('p','rs-sub',s);
    main.append(note(tr('只显示最近的实际计算点。先核对压力与体积，交点处不构造插值原子。单击原子查看配位，拖动旋转。','Only observed cases nearest the selected point are shown. Verify pressure and volume. No atoms are interpolated at crossings. Pick an atom for coordination and drag to rotate.')),grid);
    const length=el('input');length.type='number';length.step='any';length.min='0';length.placeholder=tr('元素默认值','Element defaults');
    const controls=row(field(tr('两侧统一成键距离 (Å)','Shared cutoff (Å)'),length));
    const redraw=[];
    controls.append(btn(tr('更新配位','Update coordination'),'phase-cn',()=>redraw.forEach(f=>f()),'plain'));
    main.insertBefore(controls,grid);
    for(const item of cases){
        const src=item.sourceRow,reader=calculationSource(api);
        const card=el('section','rs-card sc-structure'),heading=el('h3','',item.phase);
        const source=note(item.source),canvas=ref(el('canvas','swb-canvas sc-small-structure'),'phase-frame');
        canvas.hidden=true;canvas.tabIndex=0;
        const status=ref(note(),'phase-status'),readout=ref(note(),'phase-cn-value'),info=note();
        const key=el('strong','',fmt(item.p,7)+' GPa   ·   '+fmt(item.v,7)+' Å³   ·   '+fmt(item.e,8)+' eV');
        const commands=row();
        card.append(heading,source,key,commands,status,canvas,readout,info);
        grid.append(card);
        if(!src){setNote(status,tr('手动表格没有绑定结构。','Pasted data have no linked structure.'));continue;}
        let viewport,frame,selected=-1,cn,bonds,job,ticket=0;
        function draw(){
            if(!viewport || !frame)return;
            viewport.update(frame,selected,[],{angstrom:true,renderMode:'ball-stick',bonds,lighting:{material:'satin',direction:'left',intensity:.8},projection:'orthographic'});
            readout.textContent=cn?tr('平均配位数 ','Mean coordination ')+fmt(cn.reduce((s,n)=>s+n,0)/cn.length,6)+
                (selected>=0?'   ·   #'+(selected+1)+' '+frame.atoms[selected].element+'   CN '+cn[selected]:''):'';
        }
        async function update(){
            if(!frame || signal.aborted)return;
            job?.abort();const request=job=new AbortController();
            const f=frame;
            try{
                const uniform=length.value==='' && !length.validity.badInput?0:length.valueAsNumber;
                if(!Number.isFinite(uniform)||uniform<0)throw Error(tr('请核对截断距离。','Check the cutoff.'));
                cn=undefined;
                bonds=findBonds(frame,new Map(),true,uniform).bonds;draw();
                const detail=await inspectFrame(request.signal,{uniform,boundary:'frame',ringMax:0},frame,0,null);
                if(request!==job || signal.aborted || f!==frame)return;
                cn=detail.cn;draw();
            }catch(e){if(request===job && !signal.aborted)setNote(readout,text(e.message),true);}
        }
        function mount(f,label){
            if(signal.aborted)return;
            if(f.atoms.length>30000)throw Error(tr('超过预览上限，请在工作台打开。','Too large for preview. Use the workbench.'));
            checkCompanion(f,item,tr);
            selected=-1;frame=f;canvas.hidden=false;
            viewport?.dispose();
            viewport=mountViewport(canvas,{onPick:i=>{selected=i;draw();},onUnavailable:()=>{canvas.hidden=true;}});
            setNote(status,label);
            info.textContent=f.cell?tr('晶胞矢量 (Å) ','Cell vectors (Å) ')+f.cell.map(a=>'['+a.map(n=>fmt(n,6)).join(', ')+']').join(' '):
                tr('无晶胞，配位不计周期像。','No cell. Coordination excludes images.');
            void update();viewport.fit();
        }
        redraw.push(update);
        const list=select('phase-file',[]);
        list.hidden=true;
        const show=btn(tr('同目录结构','Find structures'),'phase-files',async()=>{
            try{
                const {files}=await scienceEntries(api,src.folder,signal);
                const names=files.map(f=>f.name).filter(n=>['poscar','cif','xyz','pdb'].includes(detectStructure(n)));
                if(!names.length)throw Error(tr('同目录没有可预览的结构文件。','No supported structure in this folder.'));
                list.replaceChildren(new doc.defaultView.Option(tr('选择实际结构…','Select a structure…'),''),...names.map(n=>new doc.defaultView.Option(n,n)));
                list.hidden=false;
            }catch(e){if(!signal.aborted)setNote(status,text(e.message),true);}
        });
        list.onchange=async()=>{
            if(!list.value)return;
            const id=++ticket,name=list.value;
            try{
                const contents=await readScienceFile(api,src.folder,name,signal);
                if(id!==ticket || signal.aborted)return;
                const data=parseStructure(contents,detectStructure(name));
                if(data.count!==1)throw Error(tr('请选择单帧结构。','Select a single-frame structure.'));
                mount(await data.getFrame(0),name+' · '+tr('手动关联，需核实对应关系。','Manually chosen. Verify the association.'));
            }catch(e){if(!signal.aborted && id===ticket)setNote(status,text(e.message),true);}
        };
        const file=btn(tr('原始输出','Open output'),'phase-log',()=>api.navigate?.(src,panel,owner),'plain');
        file.hidden=!api.navigate;
        commands.append(show,list,file);
        if(src.engine==='VASP' && src.phaseData.positions){
            const id=++ticket;
            setNote(status,tr('正在核对原始输出…','Verifying source…'));
            reader.read(src,signal,{trace:{phaseFrame:src.segment}}).then(runs=>{
                if(id!==ticket || signal.aborted)return;
                const f=runs.find(r=>r.segment===src.segment)?.phaseFrame;
                if(!f)throw Error(tr('坐标表不可用。','No usable positions table.'));
                mount(f,'OUTCAR · '+tr('段 ','run ')+src.segment+' · '+tr('步 ','step ')+src.step);
            }).catch(e=>{if(id===ticket && !signal.aborted)setNote(status,text(e.message),true);});
        }else setNote(status,tr('没有对应的完整坐标表。可手动核对同目录结构。','No complete positions for this record. Check a companion structure manually.'));
        signal.addEventListener('abort',()=>{job?.abort();reader.stop();viewport?.dispose();},{once:true});
    }
    panel.showModal();return panel;
}
