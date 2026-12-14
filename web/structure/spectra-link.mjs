import {imagePosition} from './visual/bonds.mjs';

// Separate read-only overlays keep analysis marks out of structural selections,
// undo records, atom tables, supercell creation and coordinate exports.
export function mountSpectraLink({doc,root,api,el,button,help,active,getPick,prepare,refresh}){
    if(!api)return;
    const panel=el('details','swb-spectra');
    const tag=el('p','swb-hint');
    const clear=button('清除分析标记',()=>{mark=null;refresh();});
    const controls=el('div','swb-spectra-actions');
    let mark,dialog,disposed=false;
    clear.hidden=true;tag.setAttribute('role','status');
    const families=[['cohp','COHP 成键分析'],['vaspkit','电子结构与弹性'],['thermal','声子与热力学']];
    for(const [family,label] of families){
        const b=button(label,async()=>{
            if(!prepare()||disposed)return;
            b.disabled=true;
            const original=active();
            try{
                const {showSpectra}=await import('./spectra-view.mjs');
                if(disposed||!original||original!==active())return;
                const host={...getPick(),frame:active,mark:({indices,bond})=>{
                    if(disposed||original!==active())throw Object.assign(new Error('inactive'),{problem:'inactive'});
                    mark={indices:new Set(indices),bond,frame:original};refresh();
                }};
                dialog=await showSpectra(doc,api,{family,host,parent:root});
                if(disposed)dialog.close();
            }catch(e){tag.textContent=e.message;}finally{b.disabled=false;}
        });
        b.dataset.spectrum=family;controls.append(b);
    }
    const title=el('summary','','成键、能带与热力学');
    help?.add(title,'读取同目录结果，或用内置算法计算。可先点选一根键，再打开 COHP 查看对应曲线。标记只影响显示。');
    panel.append(title,controls,tag,clear);
    function visual({frame,preview,moved,shownAtom}){
        if(mark&&mark.frame!==active())mark=null;
        clear.hidden=!mark;
        const overlay={lines:[],points:[]};
        if(!mark){tag.textContent='';return overlay;}
        if(preview||moved){
            tag.textContent='预览或回卷时暂停分析标记。';
            return overlay;
        }
        const {bond,indices}=mark;
        if(!bond){
            overlay.indices=indices;
            tag.textContent=Array.from(indices).slice(0,12).map(i=>frame.atoms[i].element+' #'+(i+1)).join(' · ')+(indices.size>12?' …':'');
            return overlay;
        }
        const {i,j,shift,ico,id}=bond;
        if(!shownAtom(i)||!shownAtom(j)){
            tag.textContent='已隐藏端点，暂停标出此键。';
            return overlay;
        }
        const color=ico>0?'#f39b44':'#3ba8fa',from=frame.atoms[i].position,to=imagePosition(frame,j,shift);
        overlay.lines.push({from,to,color,width:7,opacity:1});
        overlay.points.push({position:from,anchor:i,color,size:6},{position:to,color,size:6,...(shift.some(Boolean)?{}:{anchor:j})});
        tag.textContent='COHP #'+id+' · '+frame.atoms[i].element+(i+1)+' – '+frame.atoms[j].element+(j+1)+
            ' ['+shift.join(', ')+']'+(Number.isFinite(ico)?' · ICOHP = '+Number(ico.toPrecision(7))+' eV':'');
        return overlay;
    }
    return {panel,visual,dispose(){disposed=true;dialog?.close();}};
}
