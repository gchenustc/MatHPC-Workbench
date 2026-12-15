import {researchUI,prettyNumber} from './research-ui.mjs';
import {compareCharges,chargeData,groupValues,siteValues,headers,handExample,CHARGE_LIMIT} from './charge-comparison.mjs';

export function mountChargeComparison({doc,field,button,input,save}) {
    const {el,tr,win}=researchUI(doc);
    const panel=el('details','swb-tool-card swb-charge-compare'),labels=[];
    panel.dataset.rdtVerbatim='';
    const bind=(node,zh,en)=>{
        const refresh=()=>{node.textContent=tr(zh,en);};
        labels.push(refresh);refresh();return node;
    };
    const hint=(zh,en)=>bind(el('p','swb-hint'),zh,en);
    const action=(key,fn,zh,en,cls='')=>{
        const node=bind(button('',fn,cls),zh,en);
        node.dataset.action='charge-'+key;return node;
    };
    const row=(...nodes)=>{const bar=el('div','swb-toolbar');bar.append(...nodes);return bar;};
    const status=el('p','swb-measure'),notice=el('p','swb-hint'),results=el('div','swb-form');
    status.setAttribute('role','status');status.dataset.role='charge-status';
    notice.setAttribute('role','status');
    let model,disposed=false,page=0,revision=0,saving=false,reading=0;
    const controls={};
    let sample=false;
    const help=el('details','swb-advanced-controls');
    help.append(bind(el('summary'),'列定义与适用范围','Column definitions and limits'),
        hint('每表含表头，逗号或 Tab 分隔，最多 2 MiB、20,000 行。case 指同一结构与计算状态；occupied 是该胞吸附原子数，不是比例。ID 区分大小写，逐表唯一对应同一位点。',
            'Headers required. Use comma or tab, up to 2 MiB and 20,000 rows per table. Use the same case for one structure and state, occupied for the adatom count per cell, and unique case-sensitive site IDs.'),
        hint('groups：adsorbate（吸附原子）、terminal（近邻端位）、surface（表层）或自定义。多组用 | 分隔，重叠组不可相加。h_A、d_A 是自报高度和距离（Å），缺值填 .，该组对应均值留空。',
            'Groups: adsorbate, terminal (nearest end), surface or custom. Separate overlaps with |; do not sum overlapping groups. Enter height h_A and distance d_A in Å. A dot means missing; the corresponding group mean stays blank.'),
        hint('neutral_e 是本方法的中性原子参考电子数，不默认等于原子序数。只收净电荷 q = 中性参考 − 分配电子数（e），正值为电子亏缺。不接受 ACF 电子数或自旋列，不自动换算。',
            'neutral_e is the neutral reference for each method, not necessarily Z. Supply net q = neutral reference − assigned electrons (e); positive means a deficit. No ACF electron populations, spin columns or automatic conversion.'));
    const example=action('example',()=>{
        if (Object.values(controls).some(c=>c.area.value.trim())) return;
        for (const [k,c] of Object.entries(controls)) c.area.value=handExample[k];
        sample=true;invalidate();compare();
    },'填入手算示例（虚构）','Load synthetic hand example');
    panel.append(bind(el('summary'),'电荷对照 · Bader / Mulliken','Charge comparison · Bader / Mulliken'),
        hint('独立输入，按算例、占位数和位点 ID 对齐，不读取当前帧。两种末态净电荷定义不同，电荷差不等于转移电子数。',
            'Independent inputs, not the active frame. Match by case, occupied count and site ID. Final-state net charges use different definitions; differences are not transferred electron counts.'),
        help,example);
    for (const [key,caption] of Object.entries({geometry:['几何与分组','Geometry and groups'],bader:['Bader 净电荷','Bader net charges'],mulliken:['Mulliken 净电荷','Mulliken net charges']})) {
        const card=el('div','swb-form'),area=el('textarea'),file=input('file',{accept:'.csv,.tsv,.txt,.dat'});
        const label=el('label','swb-field'),captionNode=bind(el('span'),...caption);
        const id='swb-compare-'+key;
        area.name=id;file.name=id+'-file';
        area.rows=3;area.wrap='off';area.placeholder=headers[key];area.spellcheck=false;
        const template=el('code','swb-hint',headers[key]);
        label.append(captionNode,template,area);
        labels.push(()=>file.setAttribute('aria-label',tr('本地文件：','Local file: ')+tr(...caption)));
        controls[key]={area,file};
        area.addEventListener('input',()=>{sample=false;file.value='';invalidate();});
        file.addEventListener('change',async()=>{
            const choice=file.files?.[0];
            if (!choice || reading || disposed) return;
            area.value='';sample=false;reading++;invalidate();
            let error='';
            try {
                if (choice.size>CHARGE_LIMIT) throw Error(tr('每表最多 2 MiB。','Each table is limited to 2 MiB.'));
                const text=await choice.text();
                if (!disposed) area.value=text;
            } catch (err) {error=err.message;file.value='';}
            finally {
                reading--;
                if (!disposed) {invalidate();status.textContent=error;}
            }
        });
        card.append(label,file);panel.append(card);
    }
    const submit=action('compare',compare,'按位点对齐','Align sites','swb-primary');
    const download=action('export',async()=>{
        if (!model || saving || !save) return;
        const version=revision;
        saving=true;download.disabled=true;notice.textContent='';
        try {
            const result=await save('charge-comparison',chargeData(model));
            if (!disposed && revision===version) notice.textContent=result?.cancelled || result===false ?
                tr('已取消。','Cancelled.') : tr('已导出全部分组和位点。','All groups and sites exported.');
        } catch (err) {if (!disposed && version===revision) notice.textContent=err.message;}
        finally {saving=false;download.disabled=false;}
    },'导出全部 DAT','Export all DAT');
    download.hidden=!save;
    const mode=el('select'),groups=el('option'),sites=el('option');
    groups.value='groups';sites.value='sites';
    mode.append(bind(groups,'分组汇总','Group totals'),bind(sites,'位点明细','Site details'));
    mode.onchange=()=>{page=0;render();};
    const selector=field('',mode);
    bind(selector.firstElementChild,'查看','View');
    const holder=el('div','swb-atom-table-scroll');
    holder.tabIndex=0;
    const prev=action('prev',()=>{page--;render();},'上页','Previous'),next=action('next',()=>{page++;render();},'下页','Next');
    const where=el('span','swb-hint'),pages=row(prev,where,next);
    results.append(row(selector,download),holder,pages,notice);
    panel.append(submit,status,results);
    function invalidate() {
        revision++;model=null;results.hidden=true;holder.replaceChildren();notice.textContent='';
        status.textContent=reading ? tr('正在本地读取…','Reading locally…') : '';
        for (const {area,file} of Object.values(controls)) {area.readOnly=!!reading;file.disabled=!!reading;}
        example.disabled=!!reading || Object.values(controls).some(c=>c.area.value.trim());
        submit.disabled=!!reading;
    }
    function compare() {
        invalidate();
        if (reading) return;
        try {
            model=compareCharges(Object.fromEntries(Object.entries(controls).map(([k,c])=>[k,c.area.value])),tr);
            model.synthetic=sample;
            mode.value=model.summaries.length ? 'groups':'sites';page=0;render();
        } catch (err) {status.textContent=err.message;}
    }
    function render() {
        if (!model) return;
        results.hidden=false;
        const reasons={
            missing_geometry:tr('缺几何','missing geometry'),missing_bader:tr('缺 Bader','missing Bader'),
            missing_mulliken:tr('缺 Mulliken','missing Mulliken'),neutral_mismatch:tr('中性参考不符','neutral mismatch'),
            occupancy_mismatch:tr('吸附原子数不符','adatom count mismatch'),element_mismatch:tr('元素不符','element mismatch'),
            case_incomplete:tr('算例未通过','case excluded')
        };
        const excluded=model.cases.filter(c=>c.issues.size);
        status.textContent=(model.synthetic ? tr('虚构手算示例 · ','Synthetic hand example · ') : '')+model.sites.length+tr(' 个位点 · ',' sites · ')+model.summaries.length+tr(' 个组',' groups')+
            (excluded.length ? tr('。不汇总的算例：',' · Cases excluded: ')+excluded.length+' · '+
                [...new Set(excluded.flatMap(c=>[...c.issues]))].map(i=>reasons[i]).join(', ') : '');
        groups.disabled=!model.summaries.length;
        const summary=mode.value==='groups',records=summary ? model.summaries : model.sites;
        const table=el('table'),body=el('tbody'),head=el('thead');
        table.dataset.role='charge-'+mode.value;
        const add=(parent,tag,values)=>{
            const line=el('tr');
            for (const value of values) {
                const cell=el(tag,'',typeof value==='number' ? prettyNumber(value) : value ?? '—');
                line.append(cell);
            }
            parent.append(line);
        };
        const common=[tr('算例','Case'),tr('占位数','Occupied')];
        add(head,'th',summary ? [...common,tr('组','Group'),'n','Bader Σ (e)','Bader μ (e)','Mulliken Σ (e)','Mulliken μ (e)','μ h (Å)','μ d (Å)'] :
            [...common,'ID',tr('状态','Status'),tr('元素','Element'),tr('组','Group'),'h (Å)','d (Å)','Bader','Bader N₀','Bader q (e)','Mulliken','Mulliken N₀','Mulliken q (e)']);
        const size=20,total=Math.ceil(records.length/size);
        for (const r of records.slice(page*size,(page+1)*size)) {
            const values=summary ? groupValues(r) : siteValues(r);
            if (!summary) {
                values.pop();
                values.splice(3,0,r.issues.map(code=>reasons[code]).join(', ') || tr('已对齐','Aligned'));
            }
            add(body,'td',values);
        }
        table.append(head,body);holder.replaceChildren(table);
        pages.hidden=total<=1;prev.disabled=!page;next.disabled=page+1>=total;where.textContent=(page+1)+' / '+total;
    }
    function translate(){for (const refresh of labels) refresh();if (!model && status.textContent && !reading) compare();else render();}
    translate();invalidate();
    win.addEventListener('rdt-language-change',translate);
    return {panel,dispose(){disposed=true;win.removeEventListener('rdt-language-change',translate);}};
}
