import {parseCif,readCifRecords} from './vasp.mjs';
import {MAX_NEW_SITES} from './new-structure.mjs';
import {researchUI,setNote,prettyNumber} from './research-ui.mjs';

const validId=id=>typeof id==='string'&&/^[1-9]\d{6}$/.test(id);
const clean=(value,length=200)=>typeof value==='string'||typeof value==='number'
    ?String(value).replace(/[\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim().slice(0,length):'';
const first=(...values)=>values.map(value=>clean(value,400)).find(s=>s&&s!=='?'&&s!=='.')||'';
const invalid=()=>{throw Error('response');};

function sourceFor(row,records){
    const scalar=key=>records?.scalars.get(key);
    const id=row.id,url='https://www.crystallography.net/cod/'+id;
    const loop=records?.loops.find(l=>l.headers.includes('_publ_author_name'));
    const names=loop?.values.filter((_,i)=>i%loop.headers.length===loop.headers.indexOf('_publ_author_name'));
    const source={
        id,url:url+'.html',cifUrl:url+'.cif',
        formula:first(scalar('_chemical_formula_sum'),row.formula),
        spacegroup:first(scalar('_space_group_name_h-m_alt'),scalar('_symmetry_space_group_name_h-m'),row.spacegroup,
            scalar('_space_group_it_number'),scalar('_symmetry_int_tables_number')),
        title:first(scalar('_publ_section_title'),row.title),
        authors:first(names?.slice(0,20).join('; '),scalar('_publ_author_name'),row.authors),
        journal:first(scalar('_journal_name_full'),scalar('_journal_name_abbrev'),row.journal),
        year:first(scalar('_journal_year'),row.year),
        doi:first(scalar('_journal_paper_doi'),row.doi)
    };
    source.citation=['COD '+id,source.url,source.doi&&'DOI: '+source.doi,source.authors,
        source.journal,source.year,source.title].filter(Boolean).join(' · ');
    return source;
}

// Never infer a setting from the group name/number, or invent a unit
// occupancy for '?' / '.'. Only the ordinary CIF parser expands symmetry.
// Keep unsupported, bounded source text available as an explicit local copy.
export function inspectCodRecord(row,payload){
    const {cif,id}=payload||{};
    if(!validId(id)||row?.id!==id || typeof cif!=='string' || cif.length>1048576 ||
        new TextEncoder().encode(cif).length>1048576 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(cif))invalid();
    const lines=cif.split(/\r\n?|\n/);
    const firstLine=lines.find(line=>line.trim()&&!line.trimStart().startsWith('#'));
    if(firstLine?.trim().split(/\s+/)[0].toLowerCase()!=='data_'+id ||
        lines.filter(line=>/^\s*data_/i.test(line)).length!==1 ||
        !/^\s*_cell_length_a\s/im.test(cif) || !/^\s*_atom_site[._]/im.test(cif))invalid();
    for(const match of cif.matchAll(/^\s*_cod_database_code\s+['"]?([^'"\s]+)/gim))
        if(match[1]!==id)invalid();

    let records;
    try{records=readCifRecords(cif);}catch{return {source:sourceFor(row),cif,issue:'unsupported'};}
    if(records.id!==id || (records.scalars.has('_cod_database_code')&&records.scalars.get('_cod_database_code')!==id))invalid();
    const source=sourceFor(row,records),raw={source,cif};
    if(row.flagged)return {...raw,issue:'flagged'};
    if(row.disorder)return {...raw,issue:'disorder'};
    if(records.scalars.has('_atom_site_occupancy'))return {...raw,issue:'disorder'};
    for(const {headers,values} of records.loops){
        const coords=headers.includes('_atom_site_fract_x');
        if(coords && values.length/headers.length>MAX_NEW_SITES)return {...raw,issue:'sites'};
        const occupancy=headers.indexOf('_atom_site_occupancy');
        const disorder=headers.map((key,i)=>/^_atom_site_(?:disorder|assembly)/.test(key)?i:-1).filter(i=>i>=0);
        if(!coords&&(occupancy>=0||disorder.length))return {...raw,issue:'disorder'};
        for(let i=0;i<values.length;i+=headers.length){
            if(occupancy>=0&&['?','.',''].includes(values[i+occupancy]))return {...raw,issue:'disorder'};
            if(disorder.some(j=>values[i+j]!=='.'))return {...raw,issue:'disorder'};
        }
    }
    try{
        const frame=parseCif(cif).getFrame(0);
        if(frame.atoms.length>MAX_NEW_SITES)return {...raw,issue:'sites'};
        return {...raw,frame};
    }catch(error){
        const message=String(error.message);
        return {...raw,issue:/disorder|occupan|overlap/i.test(message)?'disorder':
            /symmetr|space.group|P1|multiplicity/i.test(message)?'symmetry':'unsupported'};
    }
}

export function showCodPicker({doc=document,parent=doc.body,save,importFrame}={}){
    const {win,tr,el,row,btn,ref,dialog}=researchUI(doc);
    const {panel,main,signal}=dialog('cod-picker',tr('从 COD 导入结构','Import from COD'),
        tr('开放晶体学数据库 · 无需账号','Crystallography Open Database · No account required'),parent);
    const labels={
        query:tr('请输入正确区分大小写的化学式（如 TiO2、NaCl）或 7 位 COD 编号。仅支持元素符号和正整数。','Enter a case-sensitive formula such as TiO2 or NaCl, or a seven-digit COD ID. Use element symbols and positive integers only.'),
        network:tr('无法连接 COD。请检查网络后重试，或使用本地 CIF。','Cannot reach COD. Check the connection or use a local CIF.'),
        missing:tr('COD 未找到该条目。','COD entry not found.'),
        denied:tr('请在桌面应用中打开此功能。','Open this feature in the desktop app.'),
        timeout:tr('COD 查询超时，请稍后重试。','The COD request timed out. Try again later.'),
        busy:tr('已有查询正在进行，请稍后重试。','A request is already running. Try again shortly.'),
        rate:tr('COD 暂时限制请求，请稍后再试。','COD is limiting queries. Try again later.'),
        size:tr('返回内容过大（检索 4 MiB，CIF 1 MiB）。可改用 7 位编号检索或选择本地文件。','Response too large (4 MiB for searches, 1 MiB for CIF). Try a seven-digit ID or a local file.'),
        response:tr('COD 返回内容或编号与预期不符，未导入。','The COD response or ID was unexpected. Nothing was imported.'),
        sites:tr('展开后超过 '+MAX_NEW_SITES+' 个位点，超出编辑器上限。','The expanded cell exceeds the editor limit of '+MAX_NEW_SITES+' sites.'),
        disorder:tr('存在无序、部分或未知占位、重合位点，不能作为满占位结构导入。','Disorder, partial or unknown occupancy, or overlapping sites cannot be imported as fully occupied.'),
        symmetry:tr('对称操作缺失、不完整或与晶胞不符。不能仅凭空间群编号猜测晶胞设置。','Symmetry operations are missing, incomplete or inconsistent. A group number alone cannot establish the cell setting.'),
        flagged:tr('该来源标有错误或撤稿信息，不能直接导入。','The entry is marked erroneous or retracted. Direct import is disabled.'),
        unsupported:tr('此 CIF 的晶胞、对称性或位点记录不受支持，未导入。','Unsupported cell, symmetry or site records. Nothing was imported.')
    };
    panel.style.width='min(880px,96vw)';
    const style=el('style');
    style.textContent='.cod-picker .rs-main{display:flex;flex-direction:column;gap:12px;overflow:auto}'+
        '.cod-picker .rs-main>*{flex:none}.cod-picker p{line-height:1.55;overflow-wrap:anywhere}'+
        '.cod-picker .cod-list{display:grid;gap:5px;max-height:27vh;overflow:auto;padding:3px}'+
        '.cod-picker .cod-list button{text-align:left;white-space:normal;word-break:break-word;display:block;width:100%;padding:10px}'+
        '.cod-picker .cod-list button[aria-pressed=true]{background:var(--soft);border-color:var(--green)}'+
        '.cod-picker .cod-entry{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.cod-picker .cod-entry input{flex:1 1 14em;min-width:80px;width:auto}'+
        '.cod-picker [aria-invalid=true]{border-color:var(--warn)}.cod-picker .cod-list button:focus-visible{outline:2px solid var(--green);outline-offset:1px}'+
        '.cod-picker .cod-source{user-select:text;color:var(--muted);font-size:12px}'+
        '.cod-picker [hidden]{display:none!important}';
    const query=ref(el('input'),'cod-query');
    query.type='search';query.autocomplete='off';query.spellcheck=false;query.maxLength=96;
    query.placeholder=tr('化学式或 7 位 COD 编号，例如 TiO2','Formula or seven-digit COD ID, e.g. TiO2');
    query.setAttribute('aria-label',query.placeholder);
    const search=btn(tr('查询 COD','Search COD'),'cod-search',lookup,'primary');
    const bar=el('div','cod-entry');bar.append(query,search);
    const tip=el('p','rs-sub',tr('查询时仅向 www.crystallography.net 发送化学式（Hill 顺序精确匹配）或编号；选择条目后才按编号读取 CIF。不上传本地文件。',
        'Search sends only a formula (exact Hill order) or ID to www.crystallography.net. Selecting an entry requests its CIF by ID. Local files stay private.'));
    const status=ref(el('p','rs-note'),'cod-status');status.setAttribute('role','status');
    const results=ref(el('section','cod-list'),'cod-list'),info=ref(el('section','rs-card'),'cod-detail');
    const actions=row();
    const saveButton=btn(tr('另存原始 CIF','Save original CIF'),'cod-save',saveSource);
    const importButton=btn(tr('导入为 P1 工作副本','Import as P1 copy'),'cod-import',apply,'primary');
    const source=el('p','cod-source'),summary=el('p'),warning=el('p','rs-note rs-problem');
    summary.tabIndex=-1;
    actions.append(importButton,saveButton);info.append(summary,source,warning,actions);
    results.hidden=info.hidden=true;
    main.append(style,bar,tip,status,results,info);
    let current,busy=false;
    const available=typeof win.rdtNative?.codRequest==='function';
    const active=()=>!signal.aborted&&panel.isConnected&&panel.open;
    function restoreFocus(target,...triggers){
        // Disabling the trigger can return focus to the document. Never pull
        // keyboard users away from another control they moved to while waiting.
        if(!doc.activeElement||doc.activeElement===doc.body||doc.activeElement===panel||triggers.includes(doc.activeElement))target?.focus();
    }
    function lock(value){
        busy=value;query.disabled=value||!available;search.disabled=value||!available;
        main.setAttribute('aria-busy',String(value));
        for(const button of results.querySelectorAll('button'))button.disabled=value;
        importButton.disabled=value||!current?.frame||!importFrame;
        saveButton.disabled=value||!current?.cif||!save;
    }
    function reset(){
        current=null;results.replaceChildren();results.hidden=info.hidden=true;
        query.removeAttribute('aria-invalid');
        setNote(status,'');lock(false);
    }
    async function request(payload){
        const result=await win.rdtNative.codRequest(payload);
        if(!result||result.error)throw Error(result?.error||'network');
        return result;
    }
    function fail(error){
        const msg=Object.hasOwn(labels,error?.message)?labels[error.message]:labels.network;
        if(error?.message==='query')query.setAttribute('aria-invalid','true');
        setNote(status,msg,true);
    }
    async function lookup(){
        if(busy||!available)return;
        const text=query.value.trim();
        reset();
        if(!text||!/^(?:[1-9]\d{6}|[A-Z][a-zA-Z0-9 ₀-₉]*)$/u.test(text)){
            fail(Error('query'));query.focus();return;
        }
        lock(true);setNote(status,tr('正在查询 COD…','Searching COD…'));
        try{
            const data=await request({op:'search',query:text});
            if(!active())return;
            if(!Array.isArray(data.rows)||data.rows.length>40||data.rows.some(r=>!validId(r?.id)))invalid();
            for(const value of data.rows){
                const label=['COD '+value.id,clean(value.formula),clean(value.spacegroup),clean(value.year),clean(value.title,100)].filter(Boolean).join(' · ');
                const choice=btn(label,'cod-result-'+value.id,()=>select(value,choice));
                choice.setAttribute('aria-pressed','false');results.append(choice);
            }
            const count=data.rows.length;
            results.hidden=!count;results.scrollTop=0;
            setNote(status,!count?tr('未找到匹配条目。核对元素大小写和原子数，或输入 7 位 COD 编号。','No matches. Check capitalization and atom counts, or use a seven-digit COD ID.'):
                (clean(data.term)||text)+' · '+tr('显示 '+count+' / '+data.total+' 条，选择一条读取 CIF。','Showing '+count+' of '+data.total+'. Select an entry to load its CIF.'));
        }catch(error){if(active())fail(error);}
        finally{if(active()){lock(false);restoreFocus(results.querySelector('button')||query,query,search);}}
    }
    async function select(value,choice){
        if(busy||!choice.isConnected)return;
        current=null;info.hidden=true;lock(true);
        for(const b of results.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===choice));
        setNote(status,tr('正在读取 CIF…','Reading CIF…'));
        try{
            const raw=await request({op:'cif',id:value.id});
            if(!active())return;
            current=inspectCodRecord(value,raw);
            const {source:origin,frame,issue}=current;
            summary.textContent=['COD '+origin.id,origin.formula,origin.spacegroup&&tr('来源空间群：','Source group: ')+origin.spacegroup,
                frame&&frame.atoms.length+tr(' 个位点',' sites'),frame&&frame.cell.map(v=>prettyNumber(Math.hypot(...v),5)).join(' × ')+' Å'].filter(Boolean).join(' · ');
            source.textContent=tr('引用原始文献及 COD：','Cite the original paper and COD: ')+origin.citation;
            importButton.hidden=!frame;
            saveButton.hidden=!save;
            info.hidden=false;
            setNote(warning,issue?labels[issue]:'',true);
            setNote(status,issue?labels[issue]+(save?tr(' 可另存原始 CIF。',' Save the original CIF instead.'):tr(' 请选择其他条目。',' Choose another entry.')):
                tr('导入后以 P1 编辑展开坐标，不还原来源空间群。需保留原始记录时请另存原始 CIF。','Import edits expanded coordinates in P1, not the source group. Save the original CIF to keep the source records.'),!!issue);
            // Keep rejection reasons visible after a separate, explicit save.
            warning.hidden=true;
        }catch(error){if(active())fail(error);}
        finally{if(active()){lock(false);restoreFocus(current?summary:choice,choice);}}
    }
    async function saveSource(){
        if(!current||busy||!save||!active())return;
        lock(true);
        try{
            const result=await save('COD-'+current.source.id+'.cif',new TextEncoder().encode(current.cif));
            if(active())setNote(status,result===false||result?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已另存原始 CIF。','Original CIF saved.'));
        }catch{if(active())setNote(status,tr('未能保存，请检查目录并使用新文件名。','Could not save. Check the location and choose a new name.'),true);}
        finally{if(active()){warning.hidden=!current.issue;lock(false);restoreFocus(saveButton);}}
    }
    async function apply(){
        if(!current?.frame||!importFrame||busy||!active())return;
        lock(true);
        try{
            const result=await importFrame(current.frame,current.source);
            if(active()&&result!==false)panel.close();
        }catch(error){if(active())setNote(status,clean(error.message)||labels.unsupported,true);}
        finally{if(active()){lock(false);restoreFocus(importButton);}}
    }
    query.onkeydown=event=>{
        if(event.key==='Enter'&&!event.isComposing&&!event.repeat){event.preventDefault();void lookup();}
    };
    query.oninput=()=>{if(!busy&&available)reset();};
    parent.addEventListener('close',()=>panel.close(),{once:true,signal});
    lock(false);
    setNote(status,available?tr('输入化学式或编号后按 Enter 查询。只有符合要求的满占位结构可导入。','Press Enter to search by formula or ID. Only supported, fully occupied structures can be imported.'):labels.denied,!available);
    panel.showModal();if(available)query.focus();
    return {panel};
}
