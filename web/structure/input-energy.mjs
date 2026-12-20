import {researchUI,prettyNumber} from './research-ui.mjs';

// Only pass the source geometry to the local calculator. No CP2K/VASP spin,
// charge, constraints, force-field controls, paths or job APIs cross this boundary.
export function inputEnergy({doc,owner,getFrame,sourceLabel,save,report,getUnitStyle}){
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
        control.textContent=tr('通用势试算','Check potential');
        control.title=tr('用内置 NEP89 或 MatterSim 1M 检查原始几何的能量、原子力和内压。独立离线计算，不读取输入参数或修改结构。',
            'Check source geometry with NEP89 or MatterSim 1M offline. Estimates energy, forces and bulk pressure. Generator settings and geometry stay unchanged.');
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
            const {showEnergyCalculator}=await import('./energy-calculator-view.mjs');
            if(!owner.open || frame!==getFrame())return;
            child=showEnergyCalculator({doc,frame,lammpsUnits:getUnitStyle?.(),sourceLabel:sourceLabel?.()||tr('输入结构 · 源原子顺序','Input · original atom order'),session,save,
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
