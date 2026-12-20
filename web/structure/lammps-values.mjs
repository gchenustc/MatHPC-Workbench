const intMax=2147483647;

function fail(code,field,zh,en){
    throw Object.assign(new Error(en),{code,issue:code,field,subject:field,zh,en});
}
function option(field,value,allowed){
    if(!allowed.includes(value))fail('invalidOption',field,'请检查选项：'+field+'。','Check the '+field+' option.');
    return value;
}
function number(field,raw,{min=0,integer=false}={}){
    const text=typeof raw==='string'?raw.trim():typeof raw==='number'?String(raw):'';
    const n=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)?Number(text):NaN;
    if(!Number.isFinite(n) || n<min || Math.abs(n)>1e30 ||
        n===0 && /[1-9]/.test(text.split(/[eE]/)[0]) || integer && (!Number.isSafeInteger(n)||n>intMax))
        fail('number',field,'请检查数值或范围：'+field+'。','Invalid number or range: '+field+'.');
    return n;
}
const positive=(key,v)=>number(key,v,{min:Number.MIN_VALUE});
const count=(key,v,min=1)=>number(key,v,{integer:true,min});
const enabled=(c,key)=>option(key,c[key],[true,false]);
function seed(key,value){
    const n=count(key,value);
    if(n>900000000)fail('seed',key,'随机种子不能超过 900000000。','Seed cannot exceed 900000000.');
    return n;
}
const tokens=value=>String(value??'').trim().split(/[,\s]+/).filter(Boolean);

export {intMax,fail,option,number,positive,count,enabled,seed,tokens};
