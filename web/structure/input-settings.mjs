// Keep a single control for each setting. Folding it never changes applicability
// or the values that the engine writes to the input file.
export function revealSetting(node){
    for(let section=node?.closest('details');section;section=section.parentElement?.closest('details')){
        section.open=true;
    }
}

export function inputSections(doc,tr){
    const updates=[];
    function element(tag,cls){
        const n=doc.createElement(tag);
        n.className=cls;
        return n;
    }
    function label(parent,tag,cls,value){
        const n=element(tag,cls);
        n.translate=false;
        n.dataset.rdtVerbatim='';
        parent.append(n);
        updates.push(()=>{
            const text=typeof value==='function'?value():tr(...value);
            if(n.textContent!==text)n.textContent=text;
        });
    }
    function lead(name,description){
        const root=element('div','ig-common');
        label(root,'strong','ig-common-name',name);
        label(root,'span','ig-common-help',description);
        return root;
    }
    function group(key,title,state,...items){
        const root=element('details','ig-settings');
        root.dataset.inputGroup=key;
        const summary=element('summary','ig-settings-toggle');
        const body=element('div','ig-settings-body');
        label(summary,'span','ig-settings-name',title);
        label(summary,'span','ig-settings-state',()=>{
            root.hidden=items.every(item=>item.hidden);
            const invalid=[...body.querySelectorAll('[aria-invalid="true"]')].some(n=>!n.closest('[hidden]'));
            root.classList.toggle('has-error',invalid);
            return invalid?tr('需检查','Check settings'):state();
        });
        body.append(...items);
        root.append(summary,body);
        return root;
    }
    function refresh(){for(const update of updates)update();}
    return {lead,group,refresh};
}
