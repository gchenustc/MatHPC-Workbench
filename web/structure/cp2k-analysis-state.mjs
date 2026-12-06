export const sameCp2kVersion=(a,b)=>Boolean(a?.signature && b?.signature && a.signature===b.signature &&
  a.size===b.size && a.mtime===b.mtime);

export const cp2kSourceState=file=>({path:file.path,format:file.format,forceUnit:file.forceUnit,version:file.version});

export function cp2kSpanLabel(span) {
  const {first,last,count,timed,cadence,missingWindows}=span;
  if (!first) return count+' 条';
  const has=value=>Number.isFinite(value);
  return [count+' 条',
    has(first.step) && has(last.step) && '步 '+first.step+'–'+last.step,
    has(first.time) && has(last.time) ? Number(first.time.toPrecision(9))+'–'+Number(last.time.toPrecision(9))+' fs' : timed+' 条有时间',
    cadence && '常见间隔 '+cadence+' 步',missingWindows && '疑似间隔缺口 '+missingWindows].filter(Boolean).join(' · ');
}

export function bindCp2kBrush(canvas,getDrawing,onSelect,onRange,onBrush) {
  let start;
  function xAt(event) {
    const drawing=getDrawing();
    if (!drawing) return;
    const x=event.clientX-canvas.getBoundingClientRect().left-drawing.left;
    const fraction=Math.max(0,Math.min(1,x/drawing.w));
    return drawing.xmin+fraction*(drawing.xmax-drawing.xmin);
  }
  canvas.addEventListener('pointerdown',event=>{
    if (event.button!==0) return;
    const at=xAt(event);
    if (at===undefined) return;
    start={id:event.pointerId,value:at,origin:event.clientX};
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove',event=>{
    if (start?.id===event.pointerId && Math.abs(start.origin-event.clientX)>=6) onBrush([start.value,xAt(event)]);
  });
  canvas.addEventListener('pointerup',event=>{
    if (start?.id!==event.pointerId) return;
    const {value,origin}=start;start=undefined;
    const at=xAt(event);
    if (!Number.isFinite(at)) {onBrush();return;}
    if (Math.abs(origin-event.clientX)<6) {onBrush();onSelect(at);}
    else onRange([Math.min(value,at),Math.max(value,at)]);
  });
  canvas.addEventListener('pointercancel',()=>{start=undefined;onBrush();});
}
