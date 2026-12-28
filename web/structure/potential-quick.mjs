import {openPotentialWorkbench} from './potential-workbench.mjs';
import {resultPrediction} from './potential-results.mjs';
import {compareForces} from './energy-plan.mjs';
import {researchUI} from './research-ui.mjs';

// Apply only coordinates and the cell to the original copy. In particular, never
// import display-only forces, create a bond topology, or overwrite atom IDs.
export function relaxedCopy(original,next){
  if(next.atoms.length!==original.atoms.length||next.atoms.some((a,i)=>a.element!==original.atoms[i].element||
    String(a.id)!==String(original.atoms[i].id??i+1)))throw Error('Atom ordering changed.');
  const atoms=original.atoms.map((a,i)=>{
    const copy={...a,position:next.atoms[i].position.slice()};
    delete copy.force;delete copy.siteEnergy;
    return copy;
  });
  return {...original,atoms,...(next.cell?{cell:next.cell.map(v=>v.slice())}:{})};
}
export function showQuickPotential(options){
  const {doc,frame,sourceLabel,save,onSinglePoint,lammpsUnits,onApply,lockBasis,onChild}=options;
  const {tr}=researchUI(doc);
  const panel=openPotentialWorkbench({doc,frame,quick:true,sourceLabel,lockBasis,lammpsUnits,saveText:save,
    applyLabel:options.applyLabel,selectedIndices:options.selectedIndices,
    onApply:onApply&&(next=>onApply(relaxedCopy(frame,next))),
    onSingle:packet=>{
      if(!onSinglePoint)return;
      const series=packet.segments.map(s=>[resultPrediction(packet,s.start)]);
      onSinglePoint({series,comparisons:series.length===2?[compareForces(series[0][0],series[1][0])]:[]});
    },
    openLegacy:async()=>{
      const {showEnergyCalculator}=await import('./energy-calculator-view.mjs');
      if(!panel.open)return;
      panel.close();onChild?.(showEnergyCalculator(options));
    },
    quickNote:onApply?tr('试算保留原结构。选好结果帧后，可应用到工作副本并撤销。','Choose a result frame to apply to a working copy. Undo is available.'):
      tr('试算保留当前输入。可另存优化结构。','Keeps the current input. Export a relaxed structure separately.')});
  return panel;
}
