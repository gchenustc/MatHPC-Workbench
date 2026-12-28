export function revealWorkbenchPanel(target,reveal) {
    if (!target?.isConnected || target.hidden) return false;
    reveal?.(target);
    for (let node=target;node;node=node.parentElement)
        if (node.tagName === 'DETAILS') node.open = true;
    const anchor = target.tagName === 'DETAILS' ? target.firstElementChild : target;
    anchor?.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
    return true;
}

export function mountWorkbenchGuide({el,button,input,field,groups,quick,reveal}) {
    const area = el('nav','swb-feature-nav');
    area.setAttribute('aria-label','工作台功能导航');
    const shortcuts = el('div','swb-feature-shortcuts');
    const guide = el('details','swb-feature-guide');
    guide.append(el('summary','','查看全部功能'));
    const search = input('search',{placeholder:'例如 晶胞、扩散、续跑',maxLength:50});
    const sections = el('div','swb-feature-groups');
    const empty = el('p','swb-hint','没有找到匹配的功能。');
    empty.hidden = true;
    guide.append(field('查找功能',search),shortcuts,sections,empty);
    area.append(guide);

    const unavailable=entry=>Boolean(entry.disabled?.() || entry.target?.hidden);
    function open(entry) {
        if (unavailable(entry)) return;
        if (entry.action) { entry.action(); return; }
        revealWorkbenchPanel(entry.target,reveal);
    }
    for (const entry of quick) {
        const control = button(entry.short || entry.label,() => open(entry));
        control.title = entry.hint;
        shortcuts.append(control);
    }
    const items = [];
    const shortcutsByEntry=new Map();
    for (const [name,entries] of groups) {
        const column = el('section','swb-feature-section');
        column.append(el('h3','',name));
        for (const entry of entries) {
            const row = el('div','swb-feature-entry');
            const control = button(entry.label,() => open(entry));
            row.append(control,el('p','swb-hint',entry.hint));
            column.append(row); items.push({entry,row,column,control});
        }
        sections.append(column);
    }
    const columns=Array.from(sections.children);
    const normalized=value=>value.normalize('NFKC').trim().toLowerCase().replace(/(^|\s)h[-‐–]bonds?\b/g,'$1hbond');
    let shown;
    function filter() {
        const text=normalized(search.value);
        const query=text.split(/\s+/).filter(Boolean);
        const translate=area.ownerDocument.defaultView.rdtLocale?.text ?? (value=>value);
        const visible=[];
        shortcuts.hidden=!!text;
        for (const item of items) {
            const {label,short,hint,keywords}=item.entry;
            const titles=[label,short].filter(Boolean).flatMap(s=>[s,translate(s)]).map(normalized);
            const haystack=normalized([...titles,hint,keywords,translate(hint)].join(' '));
            item.control.disabled=unavailable(item.entry);
            const shortcut=shortcutsByEntry.get(item.entry);
            if (shortcut) shortcut.disabled=item.control.disabled;
            item.row.hidden=!query.every(token=>haystack.includes(token));
            item.row.classList.remove('is-first-match');
            if (!item.row.hidden) {
                // A direct title match must beat incidental words in a hint
                // (e.g. "RDF" also appears in the network tool's keywords).
                item.rank=!text?0:item.control.disabled?4:titles.includes(text)?0:
                    titles.some(t=>t.startsWith(text))?1:titles.some(t=>t.includes(text))?2:3;
                visible.push(item);
            }
        }
        visible.sort((a,b)=>a.rank-b.rank);
        // Reuse the same buttons. Keep DOM order, Tab order and the action
        // on Enter aligned; clearing the query restores the catalogue order.
        const byColumn=new Map(columns.map(column=>[column,[]]));
        for (const item of visible) byColumn.get(item.column).push(item);
        const rank=column=>byColumn.get(column)[0]?.rank ?? Infinity;
        for (const column of [...columns].sort((a,b)=>rank(a)-rank(b))) {
            const rows=byColumn.get(column);
            column.hidden=!rows.length;
            column.append(...rows.map(item=>item.row));
            sections.append(column);
        }
        empty.hidden=visible.length!==0;
        const first=visible.find(item=>!item.control.disabled);
        if (text) first?.row.classList.add('is-first-match');
        shown={text,first};
    }
    search.addEventListener('input',()=>{
        filter();
        const body=search.closest('.swb-search-body');
        if (body) body.scrollTop=0;
    });
    search.addEventListener('keydown',event=>{
        if (event.key!=='Enter' || event.isComposing || event.keyCode===229 || event.defaultPrevented) return;
        // A language change can relabel these same rows while search is open.
        // Never rerank on Enter and silently activate a different command.
        const {text,first}=shown;
        if (text!==normalized(search.value) || !first || first.control.disabled || unavailable(first.entry)) {
            filter();
            return;
        }
        event.preventDefault();
        open(first.entry);
    });
    guide.addEventListener('toggle',()=>{if (guide.open) filter();});
    for (const [i,entry] of quick.entries()) shortcutsByEntry.set(entry,shortcuts.children[i]);
    filter();
    return area;
}
