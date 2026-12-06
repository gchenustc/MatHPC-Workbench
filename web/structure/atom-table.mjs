function groupAtoms(atoms,indices) {
  const groups=new Map(), byIndex=new Map(), byId=new Map();
  const count=indices?.length ?? atoms.length;
  for (let position=0;position<count;position++) {
    const index=indices ? indices[position] : position;
    const atom=atoms[index], element=atom.element ?? null;
    if (!groups.has(element)) groups.set(element,[]);
    const items=groups.get(element);
    const item={atom,index,element,offset:items.length};
    items.push(item);
    byIndex.set(index,item);
    const id=String(atom.id);
    if (!byId.has(id)) byId.set(id,[]);
    byId.get(id).push(item);
  }
  return {atoms,indices,groups,byIndex,byId,count};
}

export function mountAtomRows({el,button,input,pageSize,onCheck,onLocate,onDelete,onRestoreImages}) {
  const node=el('div','swb-atom-groups');
  const states=new Map(), controls=new Map();
  let catalog, scope, scopeBlocked=new Set();

  function mountRow({atom,index},view) {
    const row=el('tr'), first=el('td'), actions=el('td','swb-atom-table-actions');
    const firstControls=el('div','swb-atom-row-controls');
    const checkbox=input('checkbox');
    checkbox.dataset.atomCheck=String(index);
    checkbox.dataset.tableFocus='check:'+index;
    checkbox.setAttribute('aria-label',`选择原子 ${index+1} · ID ${atom.id}`);
    checkbox.addEventListener('change',()=>onCheck([index],checkbox.checked,index));
    const locate=button('#'+(index+1),()=>onLocate(index));
    locate.dataset.tableFocus='locate:'+index;
    locate.setAttribute('aria-label',`定位原子 ${index+1} · ID ${atom.id}`);
    firstControls.append(checkbox,locate);
    first.append(firstControls);
    let deleted=false, images=[];
    const toggle=button('删除',()=>onDelete(index,!deleted),'swb-danger');
    toggle.dataset.tableFocus='delete:'+index;
    const restore=button('还原镜像',()=>onRestoreImages(images));
    restore.dataset.tableFocus='restore-images:'+index;
    actions.append(toggle,restore);
    row.append(first,el('td','',String(atom.id)),el('td','',atom.element ?? '未识别'),el('td','',view.constraint(atom)),actions);
    return {row,index,update(next) {
      deleted=next.deleted.has(index);
      const checked=next.checked.has(index);
      row.dataset.deleted=String(deleted);
      row.dataset.checked=String(checked);
      checkbox.checked=checked;
      locate.disabled=next.busy || next.blocked.has(index);
      checkbox.disabled=next.busy || deleted || !checked && next.blocked.has(index);
      locate.setAttribute('aria-current',String(index===next.selected));
      const action=deleted ? '还原' : '删除';
      if (toggle.textContent!==action) toggle.textContent=action;
      toggle.classList.toggle('swb-danger',!deleted);
      toggle.disabled=next.busy || !deleted && next.blocked.has(index);
      toggle.setAttribute('aria-label',`${action}原子 ${index+1}`);
      images=next.mirrors.size ? next.mirrors.get(next.identity(atom)) ?? [] : [];
      restore.disabled=next.busy;
      restore.hidden=!images.length;
      restore.setAttribute('aria-label',`还原原子 ${index+1} 的 ${images.length} 个镜像`);
    }};
  }

  function mountGroup(element,items,state) {
    const key=element ?? '', label=element ?? '未识别';
    const details=el('details','swb-atom-element-group');
    details.dataset.elementGroup=key;
    details.open=state.open;
    const summary=el('summary','swb-atom-element-heading');
    summary.dataset.tableFocus='group:'+key;
    const check=input('checkbox');
    check.dataset.tableFocus='element:'+key;
    check.setAttribute('aria-label',`选择全部 ${label} 原子`);
    check.addEventListener('click',event=>event.stopPropagation());
    check.addEventListener('change',()=>{
      function* candidates() {
        for (const {index} of items) if (!view.blocked.has(index)) yield index;
      }
      onCheck(candidates(),check.checked);
    });
    const color=el('span','swb-legend-dot');
    color.setAttribute('aria-hidden','true');
    const count=el('span','swb-atom-element-count');
    summary.append(check,color,el('strong','',label),count);
    const body=el('div','swb-atom-element-body');
    const scroller=el('div','swb-atom-table-scroll');
    const table=el('table'),head=el('thead'),heading=el('tr'),rows=el('tbody');
    for (const name of ['序号','ID','元素','约束','画面操作']) {
      const column=el('th','',name);
      column.scope='col';
      heading.append(column);
    }
    head.append(heading); table.append(head,rows); scroller.append(table); body.append(scroller);
    const pages=Math.max(1,Math.ceil(items.length/pageSize));
    const previous=button('上一页',()=>navigate(-1));
    const next=button('下一页',()=>navigate(1));
    const pageLabel=el('span','swb-hint');
    if (pages>1) {
      const nav=el('div','swb-toolbar swb-atom-group-pages');
      previous.dataset.tableFocus='previous:'+key;
      next.dataset.tableFocus='next:'+key;
      nav.append(previous,pageLabel,next); body.append(nav);
    }
    let view, rowControls=[], mountedPage=-1;
    function renderPage(reveal) {
      if (!details.open || !view) return;
      state.page=Math.max(0,Math.min(state.page,pages-1));
      if (mountedPage!==state.page) {
        const first=state.page*pageSize;
        rowControls=items.slice(first,first+pageSize).map(item=>mountRow(item,view));
        rows.replaceChildren(...rowControls.map(control=>control.row));
        mountedPage=state.page;
        scroller.scrollTop=state.scroll;
      }
      for (const control of rowControls) control.update(view);
      previous.disabled=state.page===0;
      next.disabled=state.page===pages-1;
      pageLabel.textContent=`第 ${state.page+1} / ${pages} 页`;
      if (reveal) {
        const current=rowControls.find(control=>control.index===view.selected);
        if (current) {
          const row=current.row.getBoundingClientRect(),clip=scroller.getBoundingClientRect();
          if (row.bottom>clip.bottom) scroller.scrollTop+=row.bottom-clip.bottom;
          else if (row.top<clip.top) scroller.scrollTop-=clip.top-row.top;
        }
      }
    }
    function navigate(direction) {
      state.page+=direction;
      state.scroll=0;
      renderPage(false);
      if ((direction<0 ? previous : next).disabled) (direction<0 ? next : previous).focus({preventScroll:true});
    }
    scroller.addEventListener('scroll',()=>{if (scroller.isConnected && details.open) state.scroll=scroller.scrollTop;});
    details.addEventListener('toggle',()=>{
      if (!details.isConnected) return;
      state.open=details.open;
      if (state.open) {
        renderPage(false);
        scroller.scrollTop=state.scroll;
      } else {
        rows.replaceChildren(); rowControls=[]; mountedPage=-1;
      }
    });
    details.append(summary,body);
    return {details,update(nextView,selectedCount,selectedEligibleCount,blockedCount,revealItem) {
      view=nextView;
      const available=items.length-blockedCount;
      check.checked=available>0 && selectedEligibleCount===available;
      check.indeterminate=selectedEligibleCount>0 && selectedEligibleCount<available;
      check.disabled=!available || view.busy;
      const labelText=`已选 ${selectedCount} / ${items.length}`;
      if (count.textContent!==labelText) count.textContent=labelText;
      color.style.backgroundColor=view.color(element);
      if (revealItem) {
        state.open=details.open=true;
        const page=Math.floor(revealItem.offset/pageSize);
        if (page!==state.page) state.scroll=0;
        state.page=page;
      }
      renderPage(Boolean(revealItem));
    }};
  }

  function tally(indices) {
    const counts=new Map();
    for (const index of indices) {
      const item=catalog.byIndex.get(index);
      if (item) counts.set(item.element,(counts.get(item.element) ?? 0)+1);
    }
    return counts;
  }

  return {
    node,
    captureState() {
      return [...states].map(([element,{open,page,scroll}])=>[element,open,page,scroll]);
    },
    restoreState(rows) {
      states.clear();
      for (const row of Array.isArray(rows) ? rows : []) {
        if (!Array.isArray(row)) continue;
        const [element,open,page,scroll]=row;
        if ((element===null || typeof element==='string') && typeof open==='boolean')
          states.set(element,{open,page:Number.isSafeInteger(page) && page>=0 ? page : 0,
            scroll:Number.isFinite(scroll) && scroll>=0 ? scroll : 0});
      }
      catalog=undefined;
    },
    resetPages() {
      for (const state of states.values()) { state.page=0; state.scroll=0; }
    },
    render(atoms,indices,view) {
      const change=catalog?.atoms!==atoms || catalog?.indices!==indices;
      const focused=change && node.contains(node.ownerDocument.activeElement) ? node.ownerDocument.activeElement.dataset.tableFocus : '';
      if (change) {
        catalog=groupAtoms(atoms,indices);
        controls.clear();
        let first=true;
        for (const [element,items] of catalog.groups) {
          if (!states.has(element)) states.set(element,{open:catalog.groups.size<=5 || first,page:0,scroll:0});
          controls.set(element,mountGroup(element,items,states.get(element)));
          first=false;
        }
        node.replaceChildren(...Array.from(controls.values(),control=>control.details));
      }
      if (change || scope!==view.scope) {
        scope=view.scope;
        scopeBlocked=new Set();
        if (scope) for (const index of catalog.byIndex.keys()) if (!scope.has(index)) scopeBlocked.add(index);
      }
      const deleted=new Set();
      for (const id of view.hiddenIds) for (const item of catalog.byId.get(String(id)) ?? [])
        if (item.atom.id===id) deleted.add(item.index);
      for (const [id,elements] of view.primaryHidden) for (const item of catalog.byId.get(id) ?? [])
        if (elements.has(item.element)) deleted.add(item.index);
      const blocked=deleted.size ? new Set([...scopeBlocked,...deleted]) : scopeBlocked;
      const selectedIndices=[];
      let checkedPrimaryCount=0;
      for (const index of view.checked) if (catalog.byIndex.has(index) && !blocked.has(index)) {
        selectedIndices.push(index);
        if (view.checkedPrimary.has(index)) checkedPrimaryCount++;
      }
      const selectedEligibleCounts=tally(selectedIndices);
      const selectedCounts=blocked.size ? tally(view.checked) : selectedEligibleCounts;
      const blockedCounts=tally(blocked);
      const reveal=view.reveal ? catalog.byIndex.get(view.selected) : undefined;
      const rowView={...view,blocked,deleted};
      for (const [element,control] of controls)
        control.update(rowView,selectedCounts.get(element) ?? 0,selectedEligibleCounts.get(element) ?? 0,
          blockedCounts.get(element) ?? 0,reveal?.element===element ? reveal : null);
      if (focused) [...node.querySelectorAll('[data-table-focus]')].find(control=>control.dataset.tableFocus===focused)?.focus({preventScroll:true});
      return {count:catalog.count,available:catalog.count-blocked.size,checkedPrimaryCount};
    }
  };
}
