import {researchUI,prettyNumber} from './research-ui.mjs';

// Only pass the source geometry to the local calculator. No CP2K/VASP spin,
// charge, constraints, force-field controls, paths or job APIs cross this boundary.
export function inputEnergy({doc,owner,getFrame,sourceLabel,save,report,getUnitStyle,getBasis,actionLabel,applyFrame}){
    const {tr}=researchUI(doc);
    const control=doc.createElement('button');
    control.type='button';
    control.dataset.rs='input-energy';
    control.dataset.rdtVerbatim='';
    control.className='plain small input-energy';
    control.setAttribute('aria-haspopup','dialog');
    const session={};
    let child;
    function label(){
        control.textContent=actionLabel?.()||tr('通用势试算','ML potentials');
        control.title=tr('试算能量和力，或在目标压力下预优化。计算参数和源文件保持不变。',
            'Evaluate energy and forces or pre-relax at a target pressure. Preserves calculation settings and source files.');
    }
    label();
    doc.defaultView.addEventListener('rdt-language-change',label);
    owner.addEventListener('close',()=>{
        doc.defaultView.removeEventListener('rdt-language-change',label);
        child?.close();
    },{once:true});
    control.onclick=async()=>{
        const frame=getFrame();
        if(!frame || child?.open || !owner.open)return;
        control.disabled=true;
        try{
            const {showQuickPotential}=await import('./potential-quick.mjs');
            if(!owner.open || frame!==getFrame())return;
            child=showQuickPotential({doc,frame,lammpsUnits:getUnitStyle?.(),sourceLabel:sourceLabel?.()||tr('输入结构 · 源原子顺序','Input · original atom order'),session,save,
                lockBasis:getBasis?.(),onChild:next=>{child=next;},applyLabel:tr('用作输入结构','Use as input'),
                onApply:applyFrame&&(next=>{
                    if(!owner.open||getFrame()!==frame)throw Error(tr('来源已变化，请重新计算。','Source changed. Recompute first.'));
                    return applyFrame(next);
                }),
                onSinglePoint:run=>{
                    if(!owner.open || frame!==getFrame() || !report)return;
                    const results=run.series.map(([r])=>{
                        const atom=r.frame.atoms[r.maxIndex];
                        const pressure=r.pressure==null?'':' · P = '+prettyNumber(r.pressure,5)+' GPa';
                        return r.model+' · E/N = '+prettyNumber(r.meanEnergy,6)+' eV · Fmax = '+prettyNumber(r.maxForce,5)+
                            ' eV/Å ('+atom.element+' #'+(r.maxIndex+1)+')'+pressure+' · PBC '+r.pbc.map(x=>x?'1':'0').join('');
                    });
                    const diff=run.comparisons[0];
                    if(diff)results.push(tr('两模型力差 RMS ','Inter-model force RMS ')+prettyNumber(diff.rms,5)+' eV/Å'+
                        (diff.pressure==null?'':' · |ΔP| = '+prettyNumber(diff.pressure,5)+' GPa'));
                    report(results);
                }
            });
        }catch(e){
            if(!owner.open)return;
            const msg=tr('无法打开内置计算器，请检查本机安装。','Could not open the built-in calculator. Check your installation.');
            if(report)report([msg]);else doc.defaultView.alert(msg);
        }finally{control.disabled=!getFrame();}
    };
    return control;
}
