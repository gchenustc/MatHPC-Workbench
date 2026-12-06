let nextId=0;

export function mountPaneTabs(container,label,items,{onSelect,activate=true}={}) {
    const doc=container.ownerDocument;
    const tablist=doc.createElement('div');
    tablist.className='rdt-pane-tabs';
    tablist.setAttribute('role','tablist');
    tablist.setAttribute('aria-label',label);
    const prefix='rdt-pane-'+(++nextId);
    const tabs=items.map(({name,pane},index)=>{
        const tab=doc.createElement('button');
        tab.type='button';
        tab.textContent=name;
        tab.id=prefix+'-tab-'+index;
        pane.id=prefix+'-panel-'+index;
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-controls',pane.id);
        pane.classList.add('rdt-pane');
        pane.setAttribute('role','tabpanel');
        pane.setAttribute('aria-labelledby',tab.id);
        tab.addEventListener('click',()=>select(index));
        tab.addEventListener('keydown',event=>{
            const target=({ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1})[event.key];
            if (target===undefined) return;
            event.preventDefault();
            select(target);
            tabs[target].focus();
        });
        tablist.append(tab);
        return tab;
    });
    let current=-1;
    function select(index) {
        if (!items[index] || current===index) return;
        current=index;
        for (const [i,item] of items.entries()) {
            const selected=i===index;
            tabs[i].setAttribute('aria-selected',String(selected));
            tabs[i].tabIndex=selected ? 0 : -1;
            item.pane.classList.toggle('is-active',selected);
        }
        onSelect?.(index);
    }
    container.prepend(tablist);
    if (activate) select(0);
    return {select,tablist,current:()=>current,reveal(node) {
        const index=items.findIndex(({pane})=>pane.contains(node));
        if (index!==-1) select(index);
    }};
}

export function mountAnalysisLayout(dialog,{heading,chart,sidebar=[],footer,controls=[],controlsName='图表参数',controlsOpen=false}) {
    const doc=dialog.ownerDocument;
    const region=(tag,className,nodes)=>{
        const node=doc.createElement(tag);
        node.className=className;
        node.append(...nodes);
        return node;
    };
    const figure=region('section','rdt-result-figure',chart);
    const summary=region('aside','rdt-result-sidebar',sidebar);
    if (controls.length) {
        const caption=region('summary','',[controlsName]);
        const settings=region('details','rdt-result-settings',[caption,...controls]);
        settings.open=controlsOpen;
        summary.prepend(settings);
    }
    dialog.classList.add('rdt-result-layout');
    dialog.append(heading,region('div','rdt-result-body',[figure,summary]),region('footer','rdt-result-footer',footer));
}
