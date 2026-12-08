export const hexToRgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
export const rgbToHex=(...channels)=>'#'+channels.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');

export function hexToHsl(hex) {
  const [r,g,b]=hexToRgb(hex).map(value=>value/255);
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b),delta=hi-lo,lightness=(hi+lo)/2;
  if (!delta) return [0,0,lightness*100];
  const sector=hi===r ? (g-b)/delta : hi===g ? 2+(b-r)/delta : 4+(r-g)/delta;
  return [(sector*60+360)%360,100*delta/(1-Math.abs(2*lightness-1)),100*lightness];
}

export function hslToHex(hue,saturation,lightness) {
  const l=lightness/100, chroma=(1-Math.abs(2*l-1))*saturation/100;
  const phase=hue%360/60, side=chroma*(1-Math.abs(phase%2-1));
  const channels=[[chroma,side,0],[side,chroma,0],[0,chroma,side],[0,side,chroma],[side,0,chroma],[chroma,0,side]][Math.floor(phase)];
  return rgbToHex(...channels.map(n=>(n+l-chroma/2)*255));
}
