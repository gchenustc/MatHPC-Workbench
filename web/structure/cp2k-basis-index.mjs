const elements=new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' '));
// The contraction table identifies a basis. Its alias need not have a standard prefix.
export const cp2kBasisName=/^[A-Za-z0-9][A-Za-z0-9_.+*(),\/-]{0,119}$/;
const maxBytes=8*1024*1024,maxLines=250000,maxEntries=20000,maxSets=256,maxPrimitives=2000;
const bad=()=>{throw Object.assign(Error('文件不是完整、可识别的 CP2K 基组文本，或含有赝势/无效内容。'),
    {english:'The file is not complete, recognized CP2K basis text, or contains a potential/invalid content.'});};
const integer=(s,min=0,max=100000)=>/^(?:0|[1-9]\d*)$/.test(s)&&Number(s)>=min&&Number(s)<=max;
const number=s=>/^[+-]?(?:(?:\d+(?:\.\d*)?)|(?:\.\d+))(?:[EeDd][+-]?\d+)?$/.test(s)&&Number.isFinite(Number(s.replace(/[dD]/,'E')));
const clean=line=>line.replace(/#.*/,'').replace(/!.*/, '').trim();

// CP2K data files may also contain legacy aliases, disabled entries and
// orbital-column labels. Index only complete tables, never an isolated header.
function header(value) {
    const parts=value.split(/\s+/);
    if(parts.length<2 || parts.length>32 || !/^[a-z]{1,2}$/i.test(parts[0]))return;
    const element=parts[0][0].toUpperCase()+parts[0].slice(1).toLowerCase();
    if(!elements.has(element))return;
    const names=parts.slice(1).filter(name=>cp2kBasisName.test(name));
    if(names.length && !names.some(name=>/^(?:GTH[-_](?:PBE|POTENTIAL)|ALL$)/i.test(name)))return {element,names};
}

function tableEnd(rows,index) {
    const count=rows[index++];
    if(!integer(count,1,maxSets))return;
    for(let set=0;set<Number(count);set++) {
        const group=rows[index++]?.split(/\s+/);
        if(!group || group.length<5 || !group.slice(0,4).every(v=>integer(v)))return;
        // n, l_min, l_max, number of primitives, then one count per angular momentum.
        const [,lo,hi,nexp]=group.map(Number);
        const end=5+hi-lo;
        if(hi<lo || group.length<end || nexp<1 || nexp>maxPrimitives ||
            !group.slice(4,end).every(v=>integer(v)) || group.slice(end).some(v=>!/^\d+[spdfghik]$/i.test(v)))return;
        const contractions=group.slice(4,end).reduce((sum,n)=>sum+Number(n),0);
        if(!contractions)return;
        for(let row=0;row<nexp;row++) {
            const values=rows[index++]?.split(/\s+/);
            if(!values || values.length<contractions+1 || !values.every(number) ||
                values.slice(contractions+1).some(value=>Number(value.replace(/[dD]/,'E'))!==0))return;
        }
    }
    return index;
}

export function indexCp2kBasis(text,{onSkipped}={}) {
    if(typeof text!=='string'||!text.length||text.length>maxBytes||text.includes('\0')||
        /[^\x09\x0a\x0d\x20-\x7e\u0080-\uffff]/u.test(text))bad();
    const lines=text.split(/\r?\n/);
    if(lines.length>maxLines)bad();
    const rows=lines.map(clean).filter(Boolean);
    const result=new Map();
    let entries=0,skipped=0;
    for(let i=0;i<rows.length;) {
        const info=header(rows[i++]);
        const end=info && tableEnd(rows,i);
        if(!end){
            skipped++;
            while(i<rows.length && !header(rows[i]))i++;
            continue;
        }
        const {element,names}=info;
        const bucket=result.get(element)??[];
        for(const name of names)if(!bucket.includes(name))bucket.push(name);
        if(bucket.length>512 || ++entries>maxEntries)bad();
        result.set(element,bucket);
        i=end;
    }
    if(!entries)bad();
    if(skipped)onSkipped?.(skipped);
    return result;
}
