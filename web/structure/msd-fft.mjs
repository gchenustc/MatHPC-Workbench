// FFT autocorrelation of a zero-padded Cartesian displacement series.
export function makeLagAccumulator(length,{correlation=false,kernel,metrics}={}) {
    let size = 1;
    while (size < 2*length) size *= 2;
    let bitReverse, imaginary;
    const cosine = new Float64Array(size/2), sine = new Float64Array(size/2);
    for (let i=0;i<cosine.length;i++) {
        const phase = 2*Math.PI*i/size;
        cosine[i] = Math.cos(phase); sine[i] = Math.sin(phase);
    }
    const real = new Float64Array(size), squares = new Float64Array(length+1);
    // Displacements are complete. This scan now owns all three n-word
    // regions for twiddles, the real input/output, and imaginary scratch.
    const errorFactor=Number.EPSILON*32*(length+Math.log2(size));
    let scratch;
    if (!correlation && typeof kernel?.lagSums==='function' && kernel.xyz instanceof Float64Array &&
        kernel.capacity>=size && kernel.xyz.length>=size*3) {
        kernel.xyz.set(cosine);
        kernel.xyz.set(sine,size/2);
        scratch=kernel.xyz.subarray(size,2*size);
    }
    function accelerated() {
        try {
            scratch.set(real);
            if (!kernel.lagSums(size)) return false;
            // Autocorrelation is even. At zero lag it is the sum of squares;
            // at the last retained lag only one non-wrapping pair remains.
            const peak=size*squares[length];
            const tolerance=errorFactor*peak;
            if (!Number.isFinite(peak) || !(Math.abs(scratch[0]-peak)<=tolerance) ||
                !(Math.abs(scratch[length-1]-size*real[0]*real[length-1])<=tolerance)) return false;
            for (let i=1;i<length;i++)
                if (!(Math.abs(scratch[i]-scratch[size-i])<=tolerance) || Math.abs(scratch[i])>peak+tolerance) return false;
            return true;
        } catch { return false; }
    }
    function transform(inverse) {
        if (!bitReverse) {
            bitReverse = new Uint32Array(size);
            for (let i=1;i<size;i++) bitReverse[i] = (bitReverse[i>>>1]>>>1)+(i&1)*size/2;
        }
        for (let i=0;i<size;i++) {
            const j = bitReverse[i];
            if (j <= i) continue;
            const a = real[i], b = imaginary[i];
            real[i] = real[j]; imaginary[i] = imaginary[j]; real[j] = a; imaginary[j] = b;
        }
        for (let width=2;width<=size;width*=2) {
            const half = width/2, step = size/width;
            for (let offset=0;offset<size;offset+=width) for (let i=0;i<half;i++) {
                const a = offset+i, b = a+half, phase = i*step;
                const cos = cosine[phase], sin = inverse ? sine[phase] : -sine[phase];
                const r = cos*real[b]-sin*imaginary[b], q = sin*real[b]+cos*imaginary[b];
                real[b] = real[a]-r; imaginary[b] = imaginary[a]-q;
                real[a] += r; imaginary[a] += q;
            }
        }
    }
    return (history,axis,output) => {
        const stride=correlation ? 1 : 3;
        const origin = history[axis];
        let mean = 0;
        for (let i=0;i<length;i++) mean += (history[i*stride+axis]-origin)/length;
        real.fill(0);
        for (let i=0;i<length;i++) {
            const value = history[i*stride+axis]-origin-mean;
            real[i] = value;
            squares[i+1] = squares[i]+value*value;
        }
        let sums=real;
        if (scratch && accelerated()) {
            sums=scratch;
            if (metrics) metrics.accelerated++;
        } else {
            scratch=undefined;
            imaginary ??= new Float64Array(size);
            imaginary.fill(0); transform(false);
            for (let i=0;i<size;i++) real[i] = real[i]*real[i]+imaginary[i]*imaginary[i];
            imaginary.fill(0); transform(true);
        }
        if(correlation){
            // The padded transform gives linear, not circular, lag sums.
            // Normalize by lag-zero energy, including the finite-window taper.
            if(!(real[0]>0) || !Number.isFinite(real[0]))return output.fill(NaN);
            for(let lag=0;lag<output.length;lag++)output[lag]=real[lag]/real[0];
            return output;
        }
        output[0] = 0;
        for (let lag=1;lag<length;lag++) {
            const energy = squares[length-lag]+squares[length]-squares[lag]-2*sums[lag]/size;
            output[lag] = Math.max(0,energy)/(length-lag);
        }
        // Direct sums avoid subtracting full-trajectory energies at both numerically sensitive ends.
        const direct = lag => {
            let energy = 0;
            for (let i=0;i<length-lag;i++) energy += (history[(i+lag)*3+axis]-history[i*3+axis])**2;
            output[lag] = energy/(length-lag);
        };
        for (let lag=1;lag<Math.min(9,length);lag++) direct(lag);
        for (let lag=Math.max(9,length-8);lag<length;lag++) direct(lag);
        return output;
    };
}
