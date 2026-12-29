import {runBaseline} from './plot-baseline.mjs';
import {measurementDat} from './plot-interval.mjs';

// Count local maxima of the signed, baseline-corrected signal in increasing
// X order. One flat top is one candidate. The endpoints are not maxima.
export function peakProfile(stats,options={}){
    const base=runBaseline(stats,options);
    if(base.reason)return base;
    if(stats.n<3)return {reason:'short'};
    const polarity=options.polarity??'peak';
    if(polarity!=='peak'&&polarity!=='valley')throw Error('peakPolarity');
    const sign=polarity==='valley'?-1:1;
    const level=k=>sign*base.corrected(base.sample(k));
    let peaks=new Uint32Array(32),count=0,preferred=0,best=0,ties=0;
    let left=0,prev=level(0),rising=false;
    if(!Number.isFinite(prev))return {reason:'precision'};
    for(let k=1;k<stats.n;k++){
        const v=level(k);
        if(!Number.isFinite(v))return {reason:'precision'};
        if(v===prev)continue;
        if(rising&&v<prev&&prev>0){
            if(2*count===peaks.length){
                const next=new Uint32Array(peaks.length*2);
                next.set(peaks);peaks=next;
            }
            peaks[count*2]=left;peaks[count*2+1]=k-1;
            if(prev>best){best=prev;preferred=count;ties=1;}
            else if(prev===best)ties++;
            count++;
        }
        rising=v>prev;left=k;prev=v;
    }
    if(!count)return {reason:'none'};
    return {base,sign,polarity,level,count,peaks:peaks.subarray(0,count*2),preferred,ties,best};
}

// Project measured X values using the actual chart transform, including
// padding for stroke widths. A plateau is selectable along its whole span.
export function nearestPeak(profile,position,project=x=>x){
    if(!profile?.count||!Number.isFinite(position))return;
    const {base:{stats:{index:{curve:{x}}},sample},peaks,count}=profile;
    const at=k=>project(x[sample(peaks[k])]);
    let lo=0,hi=count;
    while(lo<hi){
        const mid=(lo+hi)>>>1;
        if(at(2*mid+1)<position)lo=mid+1;
        else hi=mid;
    }
    if(lo===0)return 0;
    if(lo===count)return count-1;
    return position-at(2*lo-1)<=at(2*lo)-position?lo-1:lo;
}

// Walk away from the selected peak until the first half-height crossing.
// A rise before crossing is a second feature or a clipped shoulder.
// Do not assign its width to a single isolated peak.
function crossing(profile,k,dir,half){
    const {base:{sample,stats:{n,index:{curve:{x}}}},level}=profile;
    let inside=level(k);
    for(let next=k+dir;next>=0&&next<n;k=next,next+=dir){
        const outside=level(next);
        if(outside>inside)return {reason:'overlap'};
        if(outside===half){
            const beyond=next+dir;
            if(beyond>=0&&beyond<n){
                if(level(beyond)>half)return {reason:'overlap'};
                if(level(beyond)===half)return {reason:'shelf'};
            }
            return {x:x[sample(next)],method:'sample',i:sample(next)+1};
        }
        if(outside<half){
            const a=sample(k),b=sample(next);
            const span=inside-outside;
            const scale=Math.max(inside,Math.abs(outside));
            const f=Number.isFinite(span)?(inside-half)/span:((inside-half)/scale)/(inside/scale-outside/scale);
            const at=f<=.5?x[a]+f*(x[b]-x[a]):x[b]+((half-outside)/span)*(x[a]-x[b]);
            if(!(f>0&&f<1&&at>Math.min(x[a],x[b])&&at<Math.max(x[a],x[b])))return {reason:'precision'};
            return {x:at,method:'linear',i:a+1,j:b+1};
        }
        inside=outside;
    }
    return {reason:'missing'};
}

export function measurePeak(profile,pick=profile.preferred){
    if(profile.reason)return {reason:profile.reason};
    const {peaks,count,level,base,sign}=profile;
    if(!Number.isInteger(pick)||pick<0||pick>=count)throw Error('peakIndex');
    const {sample,stats:{index:{curve:{x}}}}=base;
    const a=peaks[pick*2],b=peaks[pick*2+1];
    const height=level(a),half=height/2;
    if(!(half>0))return {reason:'precision'};
    const left=crossing(profile,a,-1,half),right=crossing(profile,b,1,half);
    const width=right.x-left.x;
    const first=sample(a),last=sample(b);
    return {profile,pick,first,last,x1:x[first],x2:x[last],height,half:sign*half,left,right,
        width:Number.isFinite(width)&&width>0?width:null};
}

function crossingLine(name,c){
    return '# '+name+'='+(c.x??'NA')+' method='+(c.reason||c.method)+
        (c.i?' sample='+c.i+(c.j?','+c.j:''):'');
}

export function peakDat(measurement){
    const {profile,pick,first,last,x1,x2,height,half,left,right,width}=measurement;
    if(!profile)throw Error('peakUnavailable');
    const {base:{stats,baseline,left:y0,right:y1,at,corrected},polarity,count}=profile;
    const {unit,x}=stats.index.curve;
    return measurementDat(stats,{
        comments:[
            '# feature='+polarity+' ordinal='+ (pick+1)+' of='+count+' order=increasing_x',
            '# baseline='+baseline+' y_at_x_min='+y0+' y_at_x_max='+y1+' corrected_y=y-baseline',
            '# peak_x_min='+x1+' peak_x_max='+x2+' sample_at_x_min='+ (first+1)+' sample_at_x_max='+ (last+1),
            '# height='+height+' half_signed='+half+' fwhm='+(width??'NA'),
            crossingLine('left_x',left),crossingLine('right_x',right),
            '# Half level follows the baseline. Crossings are metadata only. Sample and run numbers start at 1.'
        ],
        columns:['baseline','corrected_y','half_level_y'],
        units:[unit,unit,unit],
        extra:i=>{const b=at(x[i]);return [b,corrected(i),b+half];}
    });
}
