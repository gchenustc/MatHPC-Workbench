export const sameCp2kVersion=(a,b)=>Boolean(a?.signature && b?.signature && a.signature===b.signature &&
  a.size===b.size && a.mtime===b.mtime);

export const cp2kSourceState=file=>({path:file.path,format:file.format,forceUnit:file.forceUnit,version:file.version,
  // Only persist an explicit choice, never promote inferred header evidence to a user override.
  ...(file.format==='velocity-xyz' && {velocityUnit:file.velocityUnit ?? 'unknown'})});

// Only explicit vector units belong to a checked revision. Header units are read again.
export function cp2kManualUnit(file) {
  const unit=file.format==='force-xyz' ? file.forceUnit : file.format==='velocity-xyz' ? file.velocityUnit : undefined;
  return unit && unit!=='unknown' ? unit : undefined;
}
export async function readSavedCp2kSource(file,read,progress) {
  const source=await read(file.path,file.format,file.forceUnit,progress,undefined,file.velocityUnit);
  if (!cp2kManualUnit(file) || sameCp2kVersion(file.version,source.version)) return source;
  source.close();
  return read(file.path,file.format,'unknown',progress);
}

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
  const win=canvas.ownerDocument.defaultView;
  let start,paintRequest;
  function plotPosition(event) {
    const drawing=getDrawing();
    if (!drawing) return;
    const rect=canvas.getBoundingClientRect();
    const x=event.clientX-rect.left-drawing.left,y=event.clientY-rect.top-drawing.top;
    const fraction=Math.max(0,Math.min(1,x/drawing.w));
    return {value:drawing.xmin+fraction*(drawing.xmax-drawing.xmin),inside:x>=0 && x<=drawing.w && y>=0 && y<=drawing.h};
  }
  function stop() {
    start=undefined;
    if (paintRequest!==undefined) win.cancelAnimationFrame(paintRequest);
    paintRequest=undefined;
  }
  canvas.addEventListener('pointerdown',event=>{
    if (event.button!==0 || start) return;
    const point=plotPosition(event);
    if (!point?.inside) return;
    start={id:event.pointerId,value:point.value,origin:event.clientX};
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove',event=>{
    if (start?.id!==event.pointerId) return;
    const at=plotPosition(event)?.value;
    const range=Number.isFinite(at) && Math.abs(start.origin-event.clientX)>=6 ? [start.value,at] : undefined;
    if (!range && !start.range) return;
    start.range=range;
    if (paintRequest===undefined) paintRequest=win.requestAnimationFrame(()=>{
      paintRequest=undefined;
      if (canvas.isConnected && start) onBrush(start.range);
    });
  });
  canvas.addEventListener('pointerup',event=>{
    if (start?.id!==event.pointerId) return;
    const {value,origin}=start;stop();
    const at=plotPosition(event)?.value;
    if (!Number.isFinite(at)) {onBrush();return;}
    if (Math.abs(origin-event.clientX)<6) {onBrush();onSelect(at);}
    else onRange([Math.min(value,at),Math.max(value,at)]);
  });
  function cancel(event) {
    if (start?.id!==event.pointerId) return;
    stop();onBrush();
  }
  canvas.addEventListener('pointercancel',cancel);
  canvas.addEventListener('lostpointercapture',cancel);
}
