// Keep stable machine-readable column suffixes separate from localized units.
const units=new Map([
  ['distance','A'],['difference','A'],['projection','A'],['volume','A3_atom'],['entropy','nat']
]);
export function cvUnit(cv){return units.get(cv.kind)??'unitless';}

export function biasUnits(kind,tr){
  const unit=({A:'Å',A3_atom:tr('Å³/原子','Å³/atom'),nat:'nat',unitless:''})[cvUnit({kind})];
  return {unit,stiffness:unit==='Å'?'eV/Å²':unit?'eV/('+unit+')²':'eV'};
}

export function biasAxes(key,v){
  switch(key){
    case 'biasMeta':case 'biasOpes':case 'biasUmbrella':
      return v.dim==='two'?[v.cv,v.cv2]:[v.cv];
    case 'biasLearned':return [v.learned];
    case 'biasReference':return ['similarity','similarity'];
    case 'biasBand':return ['band'];
    default:return [];
  }
}

export function biasLabels(key,v,tr){
  const labels={};
  for(const [i,kind] of biasAxes(key,v).entries()){
    const {unit,stiffness}=biasUnits(kind,tr);
    const n=i+1,suffix=i?'2':'',u=' ('+(unit||tr('无量纲','unitless'))+')';
    if(kind==='distance'||kind==='difference'){
      const rows=kind==='distance'?'A B':'A B C';
      labels['sites'+n]=tr('原子行号 '+n+'（'+rows+'）','Atom rows '+n+' ('+rows+')');
    }
    if(key==='biasUmbrella'||key==='biasBand'){
      const axis=tr('变量 '+n,'CV '+n);
      if(kind!=='band'){
        labels['first'+suffix]=axis+tr(' 起点',' start')+u;
        labels['last'+suffix]=axis+tr(' 终点',' end')+u;
      }
      labels['spring'+suffix]=axis+tr(' 刚度',' spring')+' ('+stiffness+')';
    }else{
      labels['sigma'+suffix]=tr('核宽度 ','Kernel width ')+n+u;
      if(!i&&v.walls){
        labels.lower=tr('下界','Lower bound')+u;
        labels.upper=tr('上界','Upper bound')+u;
        labels.wallK=tr('墙刚度','Wall stiffness')+' ('+stiffness+')';
      }
    }
  }
  return labels;
}
