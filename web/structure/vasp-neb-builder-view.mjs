import {researchUI,setNote} from './research-ui.mjs';
import {parseVasp} from './vasp.mjs';
import {matchByElement} from './atom-correspondence.mjs';
import {makeVaspNebPath,vaspNebFiles} from './vasp-neb-builder.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {batchArchive} from './batch.mjs';

export function showVaspNeb(doc,{save}={}){
    const {el,field,input,select,btn,row,ref,tr,dialog}=researchUI(doc);
    const {panel,main,signal}=dialog('rs-neb-builder',tr('\u521d\u59cb NEB \u8def\u5f84','Initial NEB path'),
        tr('\u6392\u5e8f\u3001\u63d2\u503c\u548c\u51e0\u4f55\u68c0\u67e5\uff0c\u4e0d\u662f\u4f18\u5316\u8def\u5f84\u6216\u53cd\u5e94\u52bf\u5792\u3002','Ordering, interpolation and geometry checks only. Not a relaxed path or a reaction barrier.'));
    const labels={
        limits:tr('\u4e2d\u95f4\u50cf\u987b\u4e3a 1\u201320\uff0c\u6216\u539f\u5b50\u5bf9\u68c0\u67e5\u8d85\u51fa\u4e0a\u9650\u3002','Choose 1–20 intermediate images and a path within the pair-check limit.'),
        parameters:tr('\u68c0\u67e5\u6700\u5c0f\u539f\u5b50\u8ddd\u79bb\u548c\u5468\u671f\u65b9\u5411\u3002','Check the distance threshold and periodic axes.'),
        cell:tr('\u9700\u8981\u4e24\u4efd\u540c\u6676\u80de\u3001\u96f6\u539f\u70b9\u7684 VASP \u7ed3\u6784\u3002','Use two VASP structures with the same cell and a zero origin.'),
        pairs:tr('\u539f\u5b50\u6570\u3001\u5143\u7d20\u6216\u914d\u5bf9\u4e0d\u517c\u5bb9\u3002','Atom counts, elements or pairing are incompatible.'),
        constraints:tr('\u4e24\u7aef\u7684\u9009\u62e9\u6027\u52a8\u529b\u5b66\u7ea6\u675f\u4e0d\u4e00\u81f4\u3002','Endpoint selective dynamics constraints differ.'),
        'fixed-move':tr('\u56fa\u5b9a\u65b9\u5411\u6709\u4f4d\u79fb\uff0c\u8bf7\u6838\u5bf9\u7ea6\u675f\u548c\u7aef\u70b9\u3002','A fixed direction moved. Review constraints and endpoints.'),
        tie:tr('\u5b58\u5728\u7b49\u8ddd\u5468\u671f\u955c\u50cf\uff0c\u8bf7\u9009\u62e9\u4e0d\u6298\u8fd4\u7684\u65b9\u5411\u6216\u5148\u8c03\u6574\u7aef\u70b9\u3002','Tied periodic images. Choose an explicit direct axis or adjust the endpoint.'),
        clash:tr('\u51e0\u4f55\u8fc7\u8fd1\uff0c\u672a\u5bfc\u51fa\u3002','Close approaches block export.')
    };
    const a=input('file','neb-initial'),b=input('file','neb-final');
    const images=input('number','neb-count',{min:1,max:20,step:1,value:'5'});
    const cutoff=input('number','neb-cutoff',{min:.05,max:2,step:'any',value:'.5'});
    const method=select('neb-method',[['order',tr('\u624b\u5de5\u786e\u8ba4\u540c\u884c\u5e8f','Confirm same atom order')],['auto',tr('\u6309\u5143\u7d20\u548c\u8ddd\u79bb\u5339\u914d','Match by element and distance')]],'order');
    const maxDist=input('number','neb-match-cutoff',{min:.01,max:10,step:'any',value:'1.5'});
    const confirm=input('checkbox','neb-confirm'),axes=['a','b','c'].map(key=>input('checkbox','neb-mic-'+key,{checked:true}));
    const result=ref(el('p','rs-note'),'neb-status');result.setAttribute('role','status');
    const index=input('range','neb-image',{min:0,max:1,step:1,value:0});
    const imageCaption=ref(el('p','rs-sub'),'neb-image-note');
    const data=ref(el('pre','rs-evidence-line'),'neb-pairing');
    const canvas=el('canvas','swb-canvas');canvas.setAttribute('aria-label',tr('NEB \u7ed3\u6784\u9884\u89c8','NEB structure preview'));
    canvas.style.maxHeight='320px';canvas.style.width='100%';canvas.hidden=true;
    const previewButton=btn(tr('\u68c0\u67e5\u5e76\u9884\u89c8','Check & preview'),'neb-preview',preview,'primary');
    const exportButton=btn(tr('\u5bfc\u51fa\u521d\u59cb\u8def\u5f84 ZIP','Export initial path ZIP'),'neb-export',download);
    exportButton.disabled=true;confirm.disabled=true;index.disabled=true;
    let plan,viewer,revision=0,saving=false;
    const details=el('details','rs-card');details.append(el('summary','',tr('\u67e5\u770b\u914d\u5bf9\u548c\u5f02\u5e38','Pairing and issues')),data);
    main.append(row(field(tr('\u521d\u6001 POSCAR','Initial POSCAR'),a),field(tr('\u672b\u6001 POSCAR','Final POSCAR'),b)),
        row(field(tr('\u539f\u5b50\u914d\u5bf9','Atom correspondence'),method),field(tr('\u6700\u5927\u914d\u5bf9\u8ddd\u79bb (\u00c5)','Match cutoff (\u00c5)'),maxDist),
        field(tr('\u4e2d\u95f4\u50cf\u6570','Intermediate images'),images),field(tr('\u6700\u5c0f\u5141\u8bb8\u8ddd\u79bb (\u00c5)','Minimum separation (\u00c5)'),cutoff)),
        row(...axes.map((item,i)=>field(tr('\u6700\u5c0f\u955c\u50cf ', 'Minimum image ')+['a','b','c'][i],item)),previewButton),
        result,imageCaption,index,canvas,details,row(field(tr('\u5df2\u6838\u5bf9\u539f\u5b50\u914d\u5bf9\u548c\u5468\u671f\u8def\u5f84','I reviewed the pairing and periodic path'),confirm),exportButton));
    signal.addEventListener('abort',()=>{revision++;viewer?.dispose();},{once:true});
    function toggle(){exportButton.disabled=!plan||!!plan.conflictCount||!confirm.checked||saving;}
    function reset(){revision++;plan=null;confirm.checked=false;confirm.disabled=true;index.disabled=true;canvas.hidden=true;imageCaption.textContent='';
        data.textContent='';maxDist.disabled=method.value==='order';setNote(result,'');toggle();}
    for(const item of [a,b,images,cutoff,method,maxDist,...axes])item.addEventListener('input',reset);
    confirm.addEventListener('change',toggle);index.addEventListener('input',draw);reset();panel.showModal();
    async function parse(file){
        if(!file || file.size>1024*1024)throw Error(tr('\u9009\u4e24\u4efd\u4e0d\u8d85\u8fc7 1 MiB \u7684 POSCAR\u3002','Choose two POSCAR files up to 1 MiB each.'));
        return parseVasp(await file.text(),'poscar').getFrame(0);
    }
    async function preview(){
        reset();const token=revision;
        previewButton.disabled=true;
        try{
            const [left,right]=await Promise.all([parse(a.files[0]),parse(b.files[0])]);
            if(signal.aborted||token!==revision)return;
            const periodic=axes.map(c=>c.checked);
            let pairing;
            if(method.value==='auto'){
                const matched=matchByElement({...left,pbc:periodic},{...right,pbc:periodic},{
                    cutoff:maxDist.valueAsNumber,ambiguity:.05,periodic:periodic.some(Boolean),alignment:'coordinates'});
                if(matched.vectors.length!==left.atoms.length||matched.vectors.length!==right.atoms.length) {
                    const m=matched.correspondence;
                    data.textContent=tr('\u53ea\u63a5\u53d7\u65e0\u6b67\u4e49\u7684\u5b8c\u6574\u914d\u5bf9\u3002','Only complete, unambiguous pairing is accepted.')+
                        '\nA: '+[m.ambiguousA.length,m.unmatchedA.length].join(' / ')+'\nB: '+[m.ambiguousB.length,m.unmatchedB.length].join(' / ');
                    details.open=true;
                    throw Error(tr('\u914d\u5bf9\u4e0d\u5b8c\u6574\uff1b\u8bf7\u6838\u5bf9\u539f\u5b50\u6392\u5e8f\u548c\u8ddd\u79bb\u3002','Incomplete pairing. Review atom order and distance.'));
                }
                pairing=[];for(const v of matched.vectors)pairing[v.i]=v.j;
            }
            plan=makeVaspNebPath(left,right,{images:images.valueAsNumber,periodic,pairing,minDistance:cutoff.valueAsNumber});
            const lines=plan.atoms.slice(0,100).map(p=>p.initial+' '+p.element+' \u2192 '+p.final+' | '+p.distance.toFixed(5)+' \u00c5 | ['+p.shift.join(', ')+']');
            if(plan.atoms.length>100)lines.push(tr('\u5bfc\u51fa JSON \u5305\u542b\u5b8c\u6574\u914d\u5bf9','The exported JSON contains all pairings.'));
            if(plan.conflictCount)lines.push(...plan.conflicts.map(c=>'Image '+c.image+': '+c.a+' / '+c.b+' = '+c.angstrom.toFixed(5)+' \u00c5'));
            data.textContent=lines.join('\n');details.open=true;
            setNote(result,(plan.conflictCount?labels.clash+' '+plan.conflictCount:tr('\u51e0\u4f55\u9884\u89c8\u5df2\u5c31\u7eea\uff1b\u6838\u5bf9\u540e\u624d\u80fd\u5bfc\u51fa\u3002','Geometry preview ready; review before exporting.')),Boolean(plan.conflictCount));
            index.max=plan.frames.length-1;index.value='0';index.disabled=false;confirm.disabled=!!plan.conflictCount;
            canvas.hidden=false;draw(true);toggle();
        }catch(e){if(!signal.aborted&&token===revision)setNote(result,(labels[e.code]??e.message)+(e.detail?' (#'+e.detail+')':''),true);}
        finally{if(!signal.aborted)previewButton.disabled=false;}
    }
    function draw(fit=false){
        if(!plan)return;
        const image=+index.value;
        imageCaption.textContent=tr('\u7ed3\u6784\u50cf ','Image ')+String(image).padStart(2,'0')+' / '+(plan.frames.length-1);
        viewer??=mountViewport(canvas,{});
        viewer.update(plan.frames[image],-1,[],{renderMode:'atoms',projection:'orthographic',interactive:true,angstrom:true,size:.8});
        if(fit===true)viewer.fit();
    }
    async function download(){
        if(!plan||plan.conflictCount||!confirm.checked||saving)return;
        if(!save){setNote(result,tr('\u5f53\u524d\u73af\u5883\u65e0\u6cd5\u4fdd\u5b58 ZIP\u3002','ZIP saving is unavailable.'),true);return;}
        saving=true;toggle();
        try{
            const saved=await save('MatHPC-NEB-initial-images.zip',batchArchive(vaspNebFiles(plan)));
            if(!signal.aborted&&!saved?.cancelled)setNote(result,tr('\u5df2\u4fdd\u5b58\u672c\u5730 ZIP\uff1b\u672a\u63d0\u4ea4\u4efb\u4f55\u4f5c\u4e1a\u3002','ZIP saved locally. No jobs submitted.'));
        }catch(e){if(!signal.aborted)setNote(result,labels[e.code]??e.message,true);}
        finally{saving=false;toggle();}
    }
    return panel;
}
