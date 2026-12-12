/** Redraw when layout or display density changes, including a move to another monitor. */
export function observeCanvasResize(canvases, redraw) {
  const win=canvases[0].ownerDocument.defaultView;
  const observer=typeof win.ResizeObserver==='function' ? new win.ResizeObserver(redraw) : null;
  for (const canvas of canvases) observer?.observe(canvas);
  // A theme switch changes the tick, grid and selection colors but not the
  // canvas dimensions. Respond without rebuilding a running analysis.
  const theme=typeof win.MutationObserver==='function' ? new win.MutationObserver(()=>redraw()) : null;
  theme?.observe(win.document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  let density;
  let pixelRatio=win.devicePixelRatio || 1;
  function watchDensity() {
    density?.removeEventListener('change',densityChanged);
    pixelRatio=win.devicePixelRatio || 1;
    density=win.matchMedia?.(`(resolution: ${pixelRatio}dppx)`);
    density?.addEventListener('change',densityChanged);
  }
  function densityChanged() {
    watchDensity();
    redraw();
  }
  watchDensity();
  // A density-only change can leave the CSS size unchanged and emit no resize event.
  const densityCheck=win.setInterval?.(()=>{
    if (!win.document.hidden && pixelRatio!==(win.devicePixelRatio || 1)) densityChanged();
  },500);
  win.addEventListener('resize',redraw);
  return () => {
    observer?.disconnect();
    theme?.disconnect();
    density?.removeEventListener('change',densityChanged);
    win.clearInterval?.(densityCheck);
    win.removeEventListener('resize',redraw);
  };
}
