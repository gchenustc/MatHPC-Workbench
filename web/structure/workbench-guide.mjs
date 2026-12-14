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
    guide.append(shortcuts,field('查找功能',search),sections,empty);
    area.append(guide);

    function open(entry) {
        if (entry.disabled?.()) return;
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
    function filter() {
        const query = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const visible = [];
        for (const item of items) {
            const translate=area.ownerDocument.defaultView.rdtLocale?.text ?? (value=>value);
            const {label,hint,keywords}=item.entry;
            const haystack = [label,hint,keywords,translate(label),translate(hint)].join(' ').toLowerCase();
            item.control.disabled=Boolean(item.entry.disabled?.() || item.entry.target?.hidden);
            const shortcut=shortcutsByEntry.get(item.entry);
            if (shortcut) shortcut.disabled=item.control.disabled;
            item.row.hidden = !query.every(token => haystack.includes(token));
            if (!item.row.hidden) visible.push(item);
        }
        for (const column of sections.children) column.hidden = !visible.some(item => item.column === column);
        empty.hidden = visible.length !== 0;
        return visible;
    }
    search.addEventListener('input',filter);
    search.addEventListener('keydown',event => {
        if (event.key !== 'Enter') return;
        const first = filter().find(item=>!item.control.disabled);
        if (first) { event.preventDefault(); open(first.entry); }
    });
    guide.addEventListener('toggle',()=>{if (guide.open) filter();});
    for (const [i,entry] of quick.entries()) shortcutsByEntry.set(entry,shortcuts.children[i]);
    filter();
    return area;
}
