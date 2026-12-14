import {directPair,directVector} from './elastic-lattice.mjs';
import {fmt} from './spectra-ui.mjs';
import {number} from './spectra-core.mjs';

const show=v=>'('+v.map(fmt).join(', ')+')';
function values(node,crystal){
    const text=node.value.trim();
    // Compact [110] and [1-10] are unambiguous only for three single digits.
    const compact=crystal&&/^\[([+-]?\d)([+-]?\d)([+-]?\d)\]$/.exec(text);
    const tokens=compact?compact.slice(1):(crystal?text.replace(/^\[(.*)\]$/,'$1').trim():text).split(/[\s,，]+/);
    if(tokens.length!==3||crystal&&!tokens.every(v=>/^[+-]?\d+$/.test(v)))throw Error('indices');
    return tokens.map(x=>number(x));
}

export function directionInput(ui,probe,onChange){
    const {el,ref,tr,input,field,row,select}=ui;
    const basis=select('el-basis',[['xyz',tr('笛卡尔 xyz','Cartesian xyz')],['uvw',tr('晶向 [uvw]','Direct [uvw]')]]);
    const axis=input('text','el-axis',{value:'1 0 0',maxLength:100}),cross=input('text','el-cross',{value:'0 1 0',maxLength:100});
    const custom=ref(el('p','sp-readout'),'el-point');
    const checked=input('checkbox','el-cell-check'),cellInfo=ref(el('p','rs-sub'),'el-cell-info');
    const verify=field(tr('已核对晶胞与刚度矩阵的坐标轴一致','I verified the cell and stiffness axes agree'),checked);
    const converted=ref(el('p','rs-sub'),'el-converted');
    cellInfo.style.whiteSpace=converted.style.whiteSpace='pre-line';
    custom.setAttribute('role','status');
    probe.append(row(el('h3','',tr('指定方向','Custom directions')),field(tr('输入基底','Input basis'),basis)),
        cellInfo,verify,row(field(tr('加载方向 n','Load n'),axis),field(tr('横向 m','Transverse m'),cross)),converted,custom);
    let cell,mode='xyz';
    const drafts={xyz:['1 0 0','0 1 0'],uvw:['1 0 0','0 1 0']};
    function describe(){
        const crystal=mode==='uvw';
        cellInfo.hidden=!crystal;verify.hidden=!crystal||!cell?.vectors;
        if(!crystal)return;
        const source=(cell?.source||'')+(cell?.line?' · OUTCAR L'+cell.line:'');
        const issues={
            mismatch:tr('所选晶胞与本段直接晶格不一致，不能换算。','Selected cell differs from this run. Conversion blocked.'),
            missing:tr('未找到本段晶胞。请在输入区指定 POSCAR 或 CONTCAR 后重算。','No cell in this run. Supply POSCAR or CONTCAR and recalculate.'),
            invalid:tr('晶胞读取失败、残缺或退化。请核对输入。','Unreadable, incomplete or degenerate cell. Check the input.'),
            ambiguous:tr('本段有多个不同晶胞，请指定参照结构后重算。','This run has different cells. Select a reference structure and recalculate.')
        };
        cellInfo.classList.toggle('sp-caution',!cell?.vectors||cell.kind==='chosen');
        if(!cell?.vectors){cellInfo.textContent=[source,issues[cell?.issue||'missing']].filter(Boolean).join(' · ');return;}
        const provenance=cell.kind==='matched'?tr('晶格与本段相符（分量差 ≤ 0.000005 Å）','Lattice matches this run (component difference ≤ 0.000005 Å)'):
            cell.kind==='run'?tr('本段唯一直接晶格','Unique direct lattice in this run'):
            tr('使用所选晶胞，未独立核实与张量匹配','Selected cell. Match to the tensor not independently verified.');
        cellInfo.textContent=[provenance+' · '+source,...cell.vectors.map((v,i)=>'abc'[i]+' = '+show(v)+' Å'),
            tr('按 u a + v b + w c 换算；输入三个整数，用空格分隔。','u a + v b + w c. Enter three space-separated integers.')].join('\n');
    }
    function setMode(next){
        if(next!==mode){
            drafts[mode]=[axis.value,cross.value];mode=basis.value=next;
            [axis.value,cross.value]=drafts[mode];checked.checked=false;
        }
        describe();
    }
    basis.onchange=()=>{setMode(basis.value);onChange();};
    axis.oninput=cross.oninput=checked.onchange=onChange;
    return {
        custom,
        setCell(next){cell=next;checked.checked=false;describe();},
        cartesian(n,m){setMode('xyz');axis.value=n.join(' ');cross.value=m.join(' ');onChange();},
        readAxis(){
            if(mode==='xyz')return values(axis,false);
            if(!cell?.vectors||!checked.checked)throw Error('check');
            return directVector(cell.vectors,values(axis,true)).unit;
        },
        pair(){
            if(mode==='xyz'){
                converted.textContent=tr('填入两个非零且互相垂直的笛卡尔向量。','Enter two nonzero perpendicular Cartesian vectors.');
                return {n:values(axis,false),m:values(cross,false)};
            }
            converted.textContent='';
            if(!cell?.vectors)throw Error('cell');
            const pair=directPair(cell.vectors,values(axis,true),values(cross,true));
            const line=(name,v)=>name+' = '+show(v.vector)+' Å → '+show(v.unit);
            converted.textContent=[line('n',pair.n),line('m',pair.m),'n̂ · m̂ = '+fmt(pair.cosine)].join('\n');
            if(Math.abs(pair.cosine)>1e-8)throw Error('nonorthogonal');
            if(!checked.checked)throw Error('check');
            return {n:pair.n.vector,m:pair.m.vector,crystal:{cell,load:pair.load,cross:pair.cross,nRaw:pair.n.vector,mRaw:pair.m.vector}};
        },
        error(e,fallback){
            if(mode==='xyz')return fallback;
            return ({
                cell:tr('晶胞不可用，未计算此方向。','Cell unavailable. Direction not evaluated.'),
                check:tr('请先核对晶胞及坐标轴。','Check the cell and axes first.'),
                zero:tr('零向量没有晶向，请修改输入。','Zero has no direction. Change the indices.'),
                nonorthogonal:tr('换算后 n 与 m 不垂直（|n̂·m̂| > 10⁻⁸）。未自动修正。','Converted vectors are not perpendicular (|n̂·m̂| > 10⁻⁸). No automatic correction.')
            })[e.message]||tr('请填写三项整数，例如 [1 -1 0]。','Enter three integers, e.g. [1 -1 0].');
        }
    };
}
