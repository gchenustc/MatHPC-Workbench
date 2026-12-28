// Split linear constraints without accessing coordinates or executing user input.
export function expressionTerms(formula){
  if(typeof formula!=='string'||!formula.trim()||formula.length>1024||/\d\s+\d/.test(formula))return null;
  const text=formula.replace(/\s+/g,'');
  const expr=/([+-]?)(?:(\d+(?:\.\d*)?|\.\d+)\*)?(d|angle|phi|[xyz]|h|p|com[xyz]|g)\(([\d+.,|\-]+)\)/y;
  const terms=[];let at=0;
  while(at<text.length){
    expr.lastIndex=at;
    const m=expr.exec(text);
    if(!m||at&&!m[1]||terms.length>=24)return null;
    at=expr.lastIndex;
    const weight=(m[1]==='-'?-1:1)*Number(m[2]??1),name=m[3],args=m[4];
    if(!Number.isFinite(weight)||Math.abs(weight)>1e6||weight===0||args.includes('|')&&name!=='g')return null;
    terms.push({weight,name,args});
  }
  return terms;
}
