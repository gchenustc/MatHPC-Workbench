import {actionIcon} from './analysis-ui.mjs';

export function researchUI(doc) {
    const win=doc.defaultView;
    const isEnglish=()=>(win.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en');
    const tr=(zh,en)=>isEnglish() ? en : zh;
    const text=value=>isEnglish() ? win.rdtLocale?.text?.(value) ?? value : value;
    const el=(tag,cls,label)=>{
        const node=doc.createElement(tag);
        if (cls) node.className=cls;
        if (label!=null) node.textContent=label;
        return node;
    };
    const row=(...children)=>{const node=el('div','rs-row');node.append(...children);return node;};
    const ref=(node,key)=>{if (key) node.dataset.rs=key;return node;};
    const btn=(label,key,action,cls='')=>{
        const b=ref(el('button',cls,label),key);
        b.type='button';b.onclick=action;return actionIcon(b,key);
    };
    const input=(type,key,attrs={})=>Object.assign(ref(el('input'),key),{type,...attrs});
    const select=(key,items,value)=>{
        const s=ref(el('select'),key);
        for (const [id,label] of items) s.append(new win.Option(label,id));
        if (value!=null) s.value=value;
        return s;
    };
    const field=(label,control,tip)=>{
        const node=el('label','rs-field'+(control.type==='checkbox' ? ' rs-check':''));
        const caption=el('span','',label);
        if (tip && win.rdtReading) win.rdtReading.bind(caption,tip);
        else if (tip) node.title=tip;
        if (control.type==='checkbox') node.append(control,caption);
        else node.append(caption,control);
        return node;
    };
    function dialog(cls,title,desc,parent=doc.body) {
        const panel=el('dialog','rs-space rs-dialog '+cls);
        panel.dataset.rdtVerbatim='';
        panel.setAttribute('aria-label',title);
        const header=el('header','rs-head'),main=el('div','rs-main');
        const heading=el('div','rs-heading');
        const label=el('h2','',title);
        label.dataset.glyph=cls==='rs-studio' ? 'chart' : cls==='rs-cases' ? 'layers' : 'compare';
        if (desc?.sections && win.rdtReading) {
            const head=row(label,win.rdtReading.details(desc.label||tr('说明','Details'),desc.title||title,desc.sections));
            heading.append(head);
            if (desc.summary) heading.append(el('p','rs-sub',desc.summary));
        } else {
            const summary=el('p','rs-sub',desc?.summary??desc);
            heading.append(label,summary);
        }
        const actions=row(btn(tr('关闭','Close'),'close',()=>panel.close(),'plain'));
        header.append(heading,actions);
        panel.append(header,main);parent.append(panel);
        const abort=new AbortController();
        // The nested close guard runs before a browser's native search-field
        // clear. Handle this first so one Escape does only one thing.
        const plotDialog=['rs-studio','rs-interval','sc-board','rs-unit-review'].some(name=>panel.classList.contains(name));
        const potential=panel.classList.contains('pw');
        if(plotDialog||potential)panel.addEventListener('keydown',event=>{
            const query=event.target;
            if(event.key!=='Escape'||event.isComposing||event.keyCode===229||event.defaultPrevented||
                !query.matches?.('input[type=search]')||!query.value||query.closest('dialog')!==panel)return;
            event.preventDefault();
            if(event.repeat)return;
            query.value='';
            query.dispatchEvent(new win.Event('input',{bubbles:true}));
        });
        // An async action can open two modal dialogs in one native close
        // group. Scope Escape to the focused child and preserve cancel guards.
        // The plot editor also guards held Escape after the child closes and
        // keyboard focus returns to the (possibly top-level) editor.
        if(plotDialog||(potential&&doc.querySelector('dialog[open]'))){
            doc.addEventListener('keydown',event=>{
                if(event.key!=='Escape'||event.isComposing||event.keyCode===229||event.defaultPrevented||!panel.open||
                    event.target?.closest?.('dialog')!==panel)return;
                event.preventDefault();
                if(event.repeat)return;
                if(panel.requestClose)panel.requestClose();
                else if(panel.dispatchEvent(new win.Event('cancel',{cancelable:true})))panel.close();
            },{signal:abort.signal});
        }
        panel.addEventListener('close',()=>{abort.abort();panel.remove();},{once:true});
        return {panel,actions,main,signal:abort.signal};
    }
    return {doc,win,el,ref,btn,row,select,input,field,tr,text,dialog,get english(){return isEnglish();}};
}
export const prettyNumber=(n,digits=9)=>Number.isFinite(n) ? String(Number(n.toPrecision(digits))) : '—';
export const metricText=m=>m ? prettyNumber(m.value)+' '+m.unit : '—';
export const setNote=(node,message,error=false)=>{
    node.textContent=message || '';node.classList.toggle('rs-problem',error);
    node.hidden=!message;
};
export function resultLabels(tr) {
    return {
        energy:tr('能量','Energy'),volume:tr('体积 / 面积','Volume / area'),pressure:tr('压力','Pressure'),
        moment:tr('磁矩','Moment'),force:tr('最大力','Peak force'),temperature:tr('温度','Temperature'),
        converged:tr('已收敛','Converged'),unconverged:tr('有未收敛','Not converged'),
        unknown:tr('未报告','Unreported'),limit:tr('达到上限','At limit'),
        unverified:tr('未核实','Unverified'),
        noScf:tr('FORCE_EVAL 缺 SCF 结果','FORCE_EVAL without an SCF result'),
        noEval:tr('SCF 记录缺完整 FORCE_EVAL','SCF reports without a complete FORCE_EVAL'),
        end:tr('有结束记录','End recorded'),error:tr('异常','Error'),open:tr('未见结束','No end marker'),
        md:'MD',relaxation:tr('结构优化','Relaxation'),static:tr('静态','Static'),minimize:tr('最小化','Minimization'),
        other:tr('其他','Other'),step:tr('步号','Step'),segment:tr('段','Run'),count:tr('记录','Records'),
        optimization:tr('优化','Optimization'),termination:tr('结束状态','Termination'),
        folder:tr('算例目录','Case folder'),name:tr('来源文件','Source file'),mode:tr('类型','Type'),
        engine:tr('程序','Engine'),scf:'SCF'
    };
}
export const resultStatus=r=>r.error || r.failed ? 'error' : r.ended ? 'end' : 'open';
export function convergenceText(r,labels) {
    if (r.engine==='CP2K' && (r.unreported || r.unpaired)) {
        const parts=[r.scf==='unknown' ? labels.unverified : labels[r.scf]];
        if (r.scfReports) parts.push((r.scfReports-r.scfFailures)+'/'+r.scfReports);
        if (r.unreported) parts.push(labels.noScf+': '+r.unreported);
        if (r.unpaired) parts.push(labels.noEval+': '+r.unpaired);
        return parts.join(' · ');
    }
    if (r.scfReports) return labels[r.scf]+' · '+(r.scfReports-r.scfFailures)+'/'+r.scfReports;
    return (labels[r.scf] || '—')+(r.cycles ? ' · '+r.cycles : '');
}

// Keep small lists flat. A long list can use native keyboard-accessible
// option groups without changing option values or selection events.
export function setQuantityOptions(select,items,value){
    const doc=select.ownerDocument,fragment=doc.createDocumentFragment(),groups=new Map();
    for(const [id,label,group] of items){
        if(group&&!groups.has(group)){
            const box=doc.createElement('optgroup');
            box.label=group;fragment.append(box);groups.set(group,box);
        }
        const option=doc.createElement('option');
        option.value=id;option.textContent=label;
        (groups.get(group)??fragment).append(option);
    }
    select.replaceChildren(fragment);
    if(value!=null)select.value=value;
}
