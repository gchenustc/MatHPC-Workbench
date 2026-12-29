import {buildNewStructure,newStructureTemplate,exportNewStructure,convertNewStructureSites,
    newStructureCell,parseSiteNumber,newStructureSettings,NEW_STRUCTURE_GROUPS,MAX_NEW_SITES} from './new-structure.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {fileSaveMessage} from './save-receipt.mjs';
import {elementSymbol,elementStyle} from './visual/elements.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {codEditorModel} from './cod-import.mjs';
import {normalizeElementSymbol} from './md.mjs';

const styles=[
'.swb-new-structure{color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:16px;width:min(1090px,96vw);max-width:none;max-height:94dvh;padding:0;margin:auto;box-shadow:0 24px 92px #001d3338;font-size:13px;overflow:auto}',
'.swb-new-structure::backdrop{background:#122c286e;backdrop-filter:blur(2px)}',
'.swb-new-structure :is(h2,h3,p){margin:0;letter-spacing:normal}.swb-new-structure :is(button,select,input){font:inherit;min-height:34px;border-radius:8px;padding:6px 9px}',
'.swb-new-structure button{font-weight:600;white-space:normal}.swb-new-structure input{font-variant-numeric:tabular-nums;min-width:0}.swb-new-structure input:read-only{background:var(--bg);color:var(--muted)}',
'.swb-new-structure .ns-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.swb-new-structure .ns-spread{justify-content:space-between}',
'.swb-new-structure header,.swb-new-structure footer{padding:14px 18px;background:var(--card);z-index:1}.swb-new-structure header{border-bottom:1px solid var(--line)}',
'.swb-new-structure footer{border-top:1px solid var(--line);position:sticky;bottom:0}.swb-new-structure footer p{flex:1 1 150px;overflow-wrap:anywhere}',
'.swb-new-structure .ns-columns{display:grid;grid-template-columns:minmax(0,1.18fr) minmax(0,1fr);gap:18px;padding:16px 18px}',
'.swb-new-structure .ns-edit,.swb-new-structure .ns-preview{display:flex;flex-direction:column;gap:12px;min-width:0}.swb-new-structure .ns-frame{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:12px;display:grid;gap:10px}',
'.swb-new-structure .ns-choices{display:grid;grid-template-columns:1fr 1fr;gap:10px}.swb-new-structure .ns-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}',
'.swb-new-structure label{display:grid;gap:4px;color:var(--muted);font-size:12px;min-width:0}.swb-new-structure label :is(input,select){color:var(--ink);font-size:13px;min-width:0}',
'.swb-new-structure .ns-table{overflow:auto;max-height:32dvh;min-height:96px;border:1px solid var(--line);border-radius:10px}',
'.swb-new-structure table{width:100%;min-width:424px;border-collapse:collapse;font-size:13px}.swb-new-structure :is(th,td){padding:4px;text-align:center;border-bottom:1px solid var(--line)}',
'.swb-new-structure th{color:var(--muted);font-size:12px;background:var(--bg);position:sticky;top:0;z-index:1}.swb-new-structure td input{padding:5px;width:100%;min-width:52px;text-align:center}',
'.swb-new-structure tr:focus-within,.swb-new-structure tr.ns-picked{background:var(--soft)}.swb-new-structure td button{padding:4px;min-width:28px;min-height:28px;color:var(--warn);background:transparent}',
'.swb-new-structure .ns-note{font-size:12px;color:var(--muted);line-height:1.5}.swb-new-structure .ns-alert{color:var(--warn);font-weight:500;line-height:1.45}',
'.swb-new-structure .ns-scene{position:relative;border-radius:12px;overflow:hidden;background:#0c1522}.swb-new-structure canvas{display:block;width:100%;height:clamp(220px,36dvh,395px);touch-action:none;cursor:grab}.swb-new-structure canvas.is-dragging{cursor:grabbing}',
'.swb-new-structure .ns-pills{display:flex;align-items:center;gap:6px;flex-wrap:wrap;max-height:108px;overflow:auto}.swb-new-structure .ns-pill{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--line);padding:4px 8px;border-radius:20px;font-size:12px}',
'.swb-new-structure .ns-dot{width:10px;height:10px;border:1px solid #8886;border-radius:50%}.swb-new-structure [hidden]{display:none!important}',
'.swb-new-structure input[aria-invalid=true]{border-color:var(--warn);outline:1px solid var(--warn)}.swb-new-structure .ns-note:empty{display:none}.swb-new-structure .ns-note[data-role=space-group-results]{overflow-wrap:anywhere}',
    '@media(max-width:840px){.swb-new-structure .ns-columns{grid-template-columns:minmax(0,1fr);padding:12px}.swb-new-structure .ns-table{max-height:40dvh}.swb-new-structure footer{position:static}.swb-new-structure canvas{height:270px}}'
].join('\n');

const show=n=>String(Number(n.toPrecision(8)));
function boundaryImages(frame) {
    const images=[], {toCartesian}=coordinateTransform(frame.cell);
    for (let mask=1;mask<8;mask++) {
        const shift=[0,1,2].map(i=>mask>>i&1), boundaryAtoms=new Set();
        frame.atoms.forEach((a,i)=>{
            if (shift.every((bit,j)=>!bit || a.fractional[j]===0)) boundaryAtoms.add(i);
        });
        if (boundaryAtoms.size) images.push({shift,delta:toCartesian(shift),boundaryAtoms});
    }
    return images;
}

export function openNewStructure({doc=document,save,open,browseCod=false,useForInput=false}={}) {
    const win=doc.defaultView, english=(win.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en');
    const tr=(zh,en)=>english ? en : zh;
    const el=(tag,cls='',text)=>{
        const node=doc.createElement(tag);
        if (cls) node.className=cls;
        if (text!=null) node.textContent=text;
        return node;
    };
    function wrap(cls,...nodes) {const div=el('div',cls);div.append(...nodes);return div;}
    function button(text,key,fn,cls='') {
        const node=el('button',cls,text);
        node.type='button';node.dataset.action=key;node.addEventListener('click',fn);return node;
    }
    function field(label,control) {
        const node=el('label');node.append(el('span','',label),control);return node;
    }
    function choices(name,options) {
        const select=el('select');select.name=name;
        for (const [value,text] of options) select.append(new win.Option(text,value));
        return select;
    }
    function input(name,value,label) {
        const node=Object.assign(el('input'),{type:'text',name,value,maxLength:48,autocomplete:'off',spellcheck:false});
        node.setAttribute('aria-label',label);
        return node;
    }
    const panel=el('dialog','swb-new-structure');
    panel.dataset.rdtVerbatim='';
    const title=tr('新建结构','New structure');
    panel.setAttribute('aria-label',title);
    const header=el('header','ns-bar ns-spread');
    const close=()=>panel.close();
    const codButton=button(tr('从数据库导入','Import from database'),'cod',()=>void launchCod(),'plain');
    codButton.hidden=typeof win.rdtNative?.codRequest!=='function';
    header.append(el('h2','',title),wrap('ns-bar',codButton,button(tr('关闭','Close'),'close',close,'plain')));
    const templates=choices('template',[['blank',tr('空白晶胞','Blank cell')],['fcc','Cu · FCC'],['bcc','Fe · BCC'],['nacl','NaCl · '+tr('岩盐','Rock salt')]]);
    const groupFilter=input('groupFilter','',tr('搜索空间群编号、符号或 Hall 编号','Search space-group number, symbol or Hall ID'));
    groupFilter.type='search';groupFilter.placeholder=tr('例如 225、Fm-3m、Hall 523','e.g. 225, Fm-3m, Hall 523');
    const groups=choices('group',[]);
    const halls=choices('hall',[]);
    const groupCount=el('p','ns-note');groupCount.dataset.role='space-group-results';
    groupCount.id='ns-groups-'+Math.random().toString(36).slice(2);
    groupCount.setAttribute('role','status');groupFilter.setAttribute('aria-describedby',groupCount.id);
    const basis=choices('basis',[['fractional',tr('分数坐标','Fractional')],['cartesian',tr('笛卡尔坐标 (Å)','Cartesian (Å)')]]);
    const inputs=['a','b','c','alpha','beta','gamma'].map((name,i)=>input(name,'',['a','b','c','α','β','γ'][i]));
    const cellHint=el('p','ns-note'),sourceHint=el('p','ns-note');
    sourceHint.dataset.role='cod-import-source';
    const adjust=button(tr('使晶胞参数符合此设定','Match cell to setting'),'match-setting',alignCell,'plain');
    const cellControls=wrap('ns-frame',wrap('ns-choices',field(tr('起始模板','Template'),templates),
        field(tr('搜索空间群','Find a space group'),groupFilter)),
        wrap('ns-choices',field(tr('空间群 · 230 种','Space group · all 230'),groups),field(tr('晶胞设定与原点 (Hall)','Cell setting and origin (Hall)'),halls)),groupCount,
        wrap('ns-grid',...inputs.map((node,i)=>field(['a (Å)','b (Å)','c (Å)','α (°)','β (°)','γ (°)'][i],node))),wrap('ns-bar',cellHint,adjust),sourceHint);
    const table=el('table'),head=el('thead'),columns=el('tr'),body=el('tbody');
    const names=['element','x','y','z','occupancy'],labels=[tr('元素','Element'),'x','y','z',tr('占位率','Occupancy')];
    for (const label of ['#',...labels,'']) columns.append(el('th','',label));
    head.append(columns);table.append(head,body);
    const list=el('datalist');
    list.id='mathpc-new-elements-'+Math.random().toString(36).slice(2);
    for (let i=1;i<=118;i++) list.append(new win.Option(elementSymbol(i),elementSymbol(i)));
    const rows=[];
    const add=button(tr('＋ 添加位点','＋ Add site'),'add-site',()=>{
        const row=makeRow({element:'',position:[0,0,0],occupancy:1});
        refresh();row.inputs[0].focus();
    });
    const run=button(tr('刷新预览','Refresh preview'),'preview',refresh);
    const note=el('p','ns-note',tr('每行填一个不等价位点，支持 1/2 等分数。切换坐标系时自动换算；各模板草稿仅在本窗口保留。',
        'One independent site per row. Fractions like 1/2 work. Switching coordinates converts values. Template drafts last only in this window.'));
    const edit=el('section','ns-edit');
    edit.append(cellControls,wrap('ns-bar ns-spread',el('h3','',tr('原子位点','Atomic sites')),field(tr('坐标系','Coordinates'),basis)),
        wrap('ns-table',table),list,wrap('ns-bar ns-spread',add,run),note);
    const scene=el('section','ns-preview'),canvas=el('canvas');
    canvas.tabIndex=0;canvas.setAttribute('aria-label',tr('三维晶胞预览，拖动旋转、滚轮缩放。','3D unit cell preview. Drag to rotate, scroll to zoom.'));
    const status=el('p','ns-alert'), summary=el('p'),elements=el('div','ns-pills'),selection=el('p','ns-note');
    status.setAttribute('role','status');status.dataset.role='new-structure-status';summary.dataset.role='new-structure-summary';
    const reset=button(tr('重置视图','Reset view'),'reset-view',()=>viewport.reset());
    const viewHint=el('p','ns-note',tr('拖动旋转，滚轮缩放，点击原子查看位点。边界镜像仅用于显示。','Drag to rotate, scroll to zoom, select a site to inspect. Boundary images are for display only.'));
    scene.append(wrap('ns-bar ns-spread',el('h3','',tr('三维预览','3D preview')),reset),wrap('ns-scene',canvas),summary,elements,status,selection,viewHint);
    const footer=el('footer','ns-bar'),message=el('p','ns-note');
    message.setAttribute('role','status');message.dataset.role='new-structure-guide';
    status.id=list.id+'-status';
    let invalidField;
    const locate=button(tr('定位错误','Show field'),'locate-issue',()=>invalidField?.focus(),'plain');
    locate.hidden=true;
    const cif=button(tr('另存 CIF','Save CIF'),'cif',()=>output('cif'));
    const poscar=button(tr('另存 POSCAR','Save POSCAR'),'poscar',()=>output('poscar'));
    const launch=button(useForInput ? tr('用于计算输入','Use for input') : tr('在工作台打开','Open in workbench'),'open',()=>output('poscar',true),'primary');
    launch.hidden=!open;
    footer.append(message,locate,cif,poscar,launch);
    panel.append(el('style','',styles),header,wrap('ns-columns',edit,scene),footer);
    (doc.body||doc.documentElement).append(panel);
    let current,preview,settings,selected=-1,busy=false,disposed=false,timer,active='blank',coordinates='fractional';
    const drafts=new Map(),sources=new Map();
    let codPicker,openingCod=false;
    function stash(){
        const model=read();
        model.lengths=inputs.slice(0,3).map(n=>n.value);model.angles=inputs.slice(3).map(n=>n.value);
        drafts.set(active,model);
    }
    async function launchCod(){
        if(codButton.hidden||disposed||codPicker?.open||openingCod||busy)return;
        openingCod=true;
        try{
            const {showCodPicker}=await import('./cod-picker.mjs');
            if(disposed||!panel.open)return;
            const picker=showCodPicker({doc,parent:panel,save,importFrame:(frame,source)=>{
                if(disposed||!panel.open)return false;
                const model=codEditorModel(frame,source,tr),key='cod-'+source.id;
                if(sources.size>=8&&!sources.has(key))throw Error(tr('本窗口最多保留 8 条导入草稿；请先另存后另开窗口。','This window keeps eight imported drafts. Save your work and open another window.'));
                stash();
                // Never reset an edited draft with the same database ID.
                const restored=sources.has(key);
                if(!restored){
                    const label='COD '+source.id+' · '+tr('展开到 P1','Expanded to P1');
                    drafts.set(key,model);sources.set(key,{id:source.id,spacegroup:String(source.spacegroup||'').slice(0,80),citation:String(source.citation||'').slice(0,400)});
                    templates.append(new win.Option(label,key));
                }
                load(key);
                if(restored)message.textContent=tr('已恢复本窗口的 COD 草稿，未覆盖已有修改。','Restored this window’s COD draft without replacing your edits.');
                return true;
            }});
            codPicker=picker?.panel||picker;
        }catch(error){if(!disposed)message.textContent=error.message;}
        finally{openingCod=false;}
    }
    const viewport=mountViewport(canvas,{onPick:pick,onImagePick:pick,onUnavailable:()=>{
        viewHint.textContent=tr('当前环境无法显示三维画布；仍可填写和保存结构。','3D canvas unavailable; the editor and exports are still usable.');
    }});
    function pick(index) {
        if (!current) return;
        selected=index;
        const atom=preview.atoms[index];
        selection.textContent=atom ? atom.occupants.map(s=>'#'+s.row+' '+s.element+' × '+show(s.occupancy)).join(' / ')+
            ' · '+tr('分数坐标 ','Fractional ')+atom.fractional.map(show).join(', ') : '';
        for (const [i,row] of rows.entries()) row.node.classList.toggle('ns-picked',!!atom?.occupants.some(s=>s.row===i+1));
        viewport.update(preview,selected,[],settings);
    }
    function renumber() {
        rows.forEach((row,i)=>{
            row.num.textContent=i+1;
            row.remove.setAttribute('aria-label',tr('删除第 '+(i+1)+' 行','Remove row '+(i+1)));
            row.inputs.forEach((node,j)=>node.setAttribute('aria-label',(i+1)+' · '+labels[j]));
        });
        add.disabled=rows.length>=MAX_NEW_SITES;
    }
    function makeRow(site) {
        const node=el('tr'), num=el('td');
        const values=[site.element,...site.position,site.occupancy];
        const fields=names.map((name,i)=>input(name,values[i],labels[i]));
        fields[0].placeholder='Cu';fields[0].maxLength=2;fields[0].setAttribute('list',list.id);
        const row={node,num,inputs:fields};
        const remove=row.remove=button('×','remove-site',()=>{
            const idx=rows.indexOf(row);if (idx<0) return;
            rows.splice(idx,1);node.remove();renumber();refresh();
            (rows[idx]?.inputs[0]||rows.at(-1)?.inputs[0]||add).focus();
        });
        node.append(num);
        for (const control of [...fields,remove]) {const td=el('td');td.append(control);node.append(td);}
        body.append(node);rows.push(row);renumber();
        return row;
    }
    function read() {
        return {group:Number(groups.value),hall:Number(halls.value),lengths:inputs.slice(0,3).map(n=>parseSiteNumber(n.value)),
            angles:inputs.slice(3).map(n=>parseSiteNumber(n.value)),basis:coordinates,
            sites:rows.map(({inputs:f})=>({element:f[0].value,position:f.slice(1,4).map(n=>n.value),occupancy:f[4].value}))};
    }
    const normalized=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[−–—]/g,'-').replace(/[\s_]/g,'');
    let searchTarget;
    function syncGroupOptions(value){
        const selected=Number(value)||Number(groups.value)||1,query=normalized(groupFilter.value);
        const matches=NEW_STRUCTURE_GROUPS.filter(g=>{
            if(!query)return true;
            if(/^#?\d+$/.test(query))return String(g.number).includes(query.replace('#',''));
            if(/^hall\d+$/.test(query))return newStructureSettings(g.number).some(h=>String(h.hall)===query.slice(4));
            return [g.name,g.short,g.full,...newStructureSettings(g.number).flatMap(h=>[h.name,h.full,h.hallSymbol])].some(x=>normalized(x).includes(query));
        });
        groups.replaceChildren();
        for(const g of NEW_STRUCTURE_GROUPS.filter(g=>g.number===selected||matches.includes(g)))groups.append(new win.Option('#'+g.number+' · '+g.name,g.number));
        groups.value=String(selected);
        const requested=/^#?\d+$/.test(query)?Number(query.replace('#','')):0;
        searchTarget=query&&(matches.find(g=>g.number===requested)||(matches.length===1&&matches[0]));
        groupCount.textContent=!query?tr('230 个空间群，包含 530 种 Hall 设定。','230 space groups, with 530 Hall settings.'):
            !matches.length?tr('无匹配，仍使用原空间群。清空搜索可查看全部。','No matches. Your selection is unchanged. Clear the search to show all groups.'):
            searchTarget?tr('按 Enter 选择 ','Press Enter to select ')+'#'+searchTarget.number+' · '+searchTarget.name:
            matches.length+tr(' 个匹配，请在下方选择；当前空间群保留。',' matches. Choose below; the current group is retained.');
    }
    function syncSettings(preferred){
        const options=newStructureSettings(Number(groups.value));
        const query=normalized(groupFilter.value),requested=/^hall\d+$/.test(query)?Number(query.slice(4)):0;
        halls.replaceChildren();
        for(const g of options)halls.append(new win.Option('Hall '+g.hall+(g.choice?' · '+g.choice:'')+' · '+g.hallSymbol,g.hall));
        halls.value=String(options.find(g=>g.hall===Number(preferred))?.hall||options.find(g=>g.hall===requested)?.hall||options[0]?.hall||'');
        halls.disabled=options.length<=1;
    }
    function currentMetric(){
        return newStructureSettings(Number(groups.value)).find(s=>s.hall===Number(halls.value))?.metric||'triclinic';
    }
    function syncCell() {
        const hints={
            triclinic:['α 为 b、c 夹角；β 为 a、c 夹角；γ 为 a、b 夹角。','α is between b and c, β between a and c, γ between a and b.'],
            'monoclinic-a':['单斜，唯一轴 a：β = γ = 90°。','Monoclinic, unique a axis: β = γ = 90°.'],
            'monoclinic-b':['单斜，唯一轴 b：α = γ = 90°。','Monoclinic, unique b axis: α = γ = 90°.'],
            'monoclinic-c':['单斜，唯一轴 c：α = β = 90°。','Monoclinic, unique c axis: α = β = 90°.'],
            orthorhombic:['正交设定：三个夹角均为 90°。','Orthorhombic setting: three 90° angles.'],
            tetragonal:['四方设定：a = b，三个夹角均为 90°。','Tetragonal setting: a = b, three 90° angles.'],
            hexagonal:['六方轴设定：a = b；α = β = 90°，γ = 120°。','Hexagonal axes: a = b; α = β = 90°, γ = 120°.'],
            rhombohedral:['菱方轴设定：a = b = c，α = β = γ。','Rhombohedral axes: a = b = c, α = β = γ.'],
            cubic:['立方设定：a = b = c，三个夹角均为 90°。','Cubic setting: a = b = c and three 90° angles.']
        };
        const metric=currentMetric();
        cellHint.textContent=tr(...(hints[metric]||hints.triclinic));
        adjust.disabled=metric==='triclinic';
    }
    function alignCell(){
        const metric=currentMetric();
        if(metric==='triclinic')return;
        if(['tetragonal','hexagonal','rhombohedral','cubic'].includes(metric))inputs[1].value=inputs[0].value;
        if(['rhombohedral','cubic'].includes(metric))inputs[2].value=inputs[0].value;
        if(metric==='rhombohedral')inputs[4].value=inputs[5].value=inputs[3].value;
        else {
            const free={'monoclinic-a':3,'monoclinic-b':4,'monoclinic-c':5}[metric]??-1;
            for(let i=3;i<6;i++)if(i!==free)inputs[i].value=metric==='hexagonal'&&i===5?'120':'90';
        }
        refresh();
    }
    function load(name) {
        const model=drafts.get(name) ?? newStructureTemplate(name);
        active=templates.value=name;
        const origin=sources.get(name);
        sourceHint.replaceChildren();sourceHint.hidden=!origin;
        if(origin){
            const link=el('a','','COD '+origin.id);
            link.href='https://www.crystallography.net/cod/'+origin.id+'.html';link.target='_blank';link.rel='noopener noreferrer';
            sourceHint.append(link,doc.createTextNode(' · '+tr('数据库来源；以 P1 展开的编辑副本','Database source; expanded P1 working copy')+(origin.spacegroup?' · '+origin.spacegroup:'')+(origin.citation?' · '+origin.citation:'')));
        }
        groupFilter.value='';syncGroupOptions(model.group);syncSettings(model.hall);basis.value=coordinates=model.basis;
        [...model.lengths,...model.angles].forEach((value,i)=>{inputs[i].value=value;});
        rows.length=0;body.replaceChildren();
        for (const site of model.sites) makeRow(site);
        renumber();syncCell();refresh();viewport.reset();
    }
    function syncActions() {
        codButton.disabled=busy;
        cif.disabled=busy || !current || !save;
        poscar.disabled=cif.disabled || current.partial;
        launch.disabled=busy || !current || current.partial || !open;
    }
    // Mark only an unambiguous input issue. Keep the model's original error for
    // cell metric, symmetry and multi-site conflicts instead of guessing a fix.
    function markInvalid(model){
        invalidField=inputs.find((node,i)=>{
            const n=parseSiteNumber(node.value);return !(n>0&&(i<3?n<=10000:n<180));
        });
        if(!invalidField){
            try{newStructureCell(model,tr);}catch{return;}
        }
        if(!invalidField)for(const {inputs:f} of rows){
            const occupancy=parseSiteNumber(f[4].value);
            invalidField=!normalizeElementSymbol(f[0].value)?f[0]:
                f.slice(1,4).find(node=>!(Math.abs(parseSiteNumber(node.value))<=1e6))||
                (!(occupancy>0&&occupancy<=1)?f[4]:null);
            if(invalidField)break;
        }
        if(!invalidField)return;
        invalidField.setAttribute('aria-invalid','true');
        invalidField.setAttribute('aria-describedby',status.id);
        locate.hidden=false;
    }
    function clear() {
        if(invalidField){
            invalidField.removeAttribute('aria-invalid');invalidField.removeAttribute('aria-describedby');
            invalidField=null;locate.hidden=true;
        }
        win.clearTimeout(timer);selected=-1;current=undefined;
        status.textContent=summary.textContent=selection.textContent=message.textContent='';
        for (const row of rows) row.node.classList.remove('ns-picked');
        elements.replaceChildren();
        syncActions();
    }
    function refresh() {
        clear();
        let model;
        try {
            model=read();
            if (!model.sites.length) {
                const {cell,volume}=newStructureCell(model,tr);
                preview={cell,atoms:[],pbc:[true,true,true],origin:[0,0,0]};
                settings={projection:'orthographic',angstrom:true};
                summary.textContent=show(volume)+' Å³ · '+tr('空晶胞，请添加位点。','Empty cell. Add a site.');
                message.textContent=tr('先添加位点，或选择 Cu、Fe、NaCl 模板。','Add a site or choose a Cu, Fe or NaCl template.');
                viewport.update(preview,-1,[],settings);viewport.fit();return;
            }
            current=buildNewStructure(model,tr);
            preview=current.previewFrame;
            settings={projection:'orthographic',angstrom:true,size:1.12,images:boundaryImages(preview),
                primaryCellOnly:true,atomOpacityFor:atom=>Math.max(.38,Math.min(1,atom.occupancy))};
            viewport.update(preview,-1,[],settings);viewport.fit();
            summary.textContent=current.spaceGroup.name+' · Hall '+current.spaceGroup.hall+' · '+show(current.volume)+' Å³ · '+current.sites.length+
                tr(' 个独立条目 → ',' independent entries → ')+preview.atoms.length+tr(' 个晶胞位置',' cell positions');
            for (const [symbol,count] of Object.entries(current.composition)) {
                const dot=el('span','ns-dot');dot.style.backgroundColor=elementStyle(symbol).color;
                const badge=el('span','ns-pill');badge.append(dot,doc.createTextNode(symbol+' × '+show(count)));elements.append(badge);
            }
            const notes=[];
            if (current.partial) notes.push(tr('部分或混合占位无法用 POSCAR 表示，工作台也无法重新打开这类 CIF。混合位点按占位最高的元素着色。',
                'POSCAR cannot represent partial or mixed occupancy. The workbench cannot reopen these CIFs. Mixed sites show the dominant element.'));
            if (current.duplicates.length) notes.push(tr('已合并等价重复行：','Merged equivalent duplicate rows: ')+current.duplicates.map(d=>d.row+'→'+d.original).join(', '));
            if (current.wrapped) notes.push(tr('已将跨周期坐标折回晶胞。','Coordinates outside the cell were wrapped.'));
            status.textContent=notes.join(' ');
            message.textContent=current.partial?
                (save?tr('部分或混合占位：仅可另存 CIF。','Partial or mixed occupancy: save CIF only.'):tr('当前仅可预览。','Preview only.')):
                useForInput?tr('将满占位结构带回计算输入，原文件保持不变。','Use a fully occupied structure in calculation input. Source files stay unchanged.'):
                open?tr('满占位：工作台打开的是未保存的编辑副本。','Fully occupied: the workbench opens an unsaved editable copy.'):
                save?tr('满占位：可另存 CIF 或 POSCAR。','Fully occupied: save CIF or POSCAR.'):tr('当前仅可预览。','Preview only.');
        } catch (err) {
            current=undefined;status.textContent=err.message;
            if(model)markInvalid(model);
            viewport.update(undefined,-1,[],{});
        }
        syncActions();
    }
    function schedule() {
        clear();viewport.update(undefined,-1,[],{});
        timer=win.setTimeout(refresh,150);
    }
    async function output(format,intoWorkbench=false) {
        if (busy || !current || (format==='poscar' && current.partial)) return;
        const model=current;
        busy=true;syncActions();
        try {
            const {name,text}=exportNewStructure(model,format,tr);
            const origin=sources.get(active);
            const savedText=origin && format==='cif' ? '# COD '+origin.id+' — edited/exported by MatHPC Workbench\n'+text : text;
            if (intoWorkbench) {
                const response=await open({name,text,format,source:origin,frame:structuredClone(model.frame)});
                if (!disposed && current===model) {
                    if(response!==false&&!response?.cancelled)close();
                    else message.textContent=useForInput?tr('未采用结构，草稿已保留。','Structure not applied. Your draft was kept.'):tr('未打开工作台，草稿已保留，可重试或另存。','Workbench not opened. Your draft is still here; retry or save it.');
                }
            } else {
                const response=await save(name,new TextEncoder().encode(savedText));
                if (!disposed && current===model) message.textContent=fileSaveMessage(response,tr,{
                    cancelled:tr('已取消保存。','Save cancelled.')});
            }
        } catch (error) {
            if (!disposed && current===model) message.textContent=error.message;
        } finally {busy=false;if (!disposed) syncActions();}
    }
    templates.addEventListener('change',()=>{
        stash();load(templates.value);
    });
    groupFilter.addEventListener('input',()=>syncGroupOptions(groups.value));
    groupFilter.addEventListener('keydown',event=>{
        if(event.isComposing||event.repeat)return;
        if(event.key==='Escape'&&groupFilter.value){
            event.preventDefault();event.stopPropagation();groupFilter.value='';syncGroupOptions(groups.value);
        }else if(event.key==='Enter'&&searchTarget){
            event.preventDefault();
            const target=String(searchTarget.number),keep=target===groups.value&&!/^hall\d+$/.test(normalized(groupFilter.value));
            groups.value=target;syncSettings(keep?halls.value:null);syncCell();refresh();
            groups.focus();
        }
    });
    groups.addEventListener('change',()=>{syncSettings();syncCell();refresh();});
    halls.addEventListener('change',()=>{syncCell();refresh();});
    basis.addEventListener('change',()=>{
        try {
            const sites=convertNewStructureSites(read(),basis.value,tr);
            sites.forEach((s,i)=>s.position.forEach((v,j)=>{rows[i].inputs[j+1].value=String(Number(v.toPrecision(15)));}));
            coordinates=basis.value;refresh();
        } catch (e) {
            basis.value=coordinates;refresh();
            status.textContent=e.message+' '+tr('未切换坐标系，原始数值已保留。','Coordinate system unchanged. Original values retained.');
        }
    });
    for (const node of inputs) node.addEventListener('input',()=>{syncCell();schedule();});
    body.addEventListener('input',schedule);
    panel.addEventListener('close',()=>{disposed=true;win.clearTimeout(timer);viewport.dispose();panel.remove();},{once:true});
    panel.showModal();load('blank');
    if(!browseCod||codButton.hidden)templates.focus();
    if(browseCod)void launchCod();
    return {panel,close};
}
