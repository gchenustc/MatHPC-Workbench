// Row-major linear maps and their input adjoints for the offline atomistic
// calculators. W is [outputs,inputs]. transpose=0 computes x W^T, 1 x W.
// No imports, threads, host pointers or model-dependent code.
#include <wasm_simd128.h>
typedef v128_t Vec;

static inline Vec muladd(Vec a, Vec b, Vec c) {
    return wasm_f32x4_add(wasm_f32x4_mul(a, b), c);
}

// Transpose 4x4 once per tile rather than once per input row.
static inline void pack4(float *dst, const float *w, int k) {
    Vec a = wasm_v128_load(w), b = wasm_v128_load(w+k);
    Vec c = wasm_v128_load(w+2*k), d = wasm_v128_load(w+3*k);
    Vec ab0 = wasm_i32x4_shuffle(a,b,0,4,1,5), ab1 = wasm_i32x4_shuffle(a,b,2,6,3,7);
    Vec cd0 = wasm_i32x4_shuffle(c,d,0,4,1,5), cd1 = wasm_i32x4_shuffle(c,d,2,6,3,7);
    wasm_v128_store(dst,    wasm_i32x4_shuffle(ab0,cd0,0,1,4,5));
    wasm_v128_store(dst+8,  wasm_i32x4_shuffle(ab0,cd0,2,3,6,7));
    wasm_v128_store(dst+16, wasm_i32x4_shuffle(ab1,cd1,0,1,4,5));
    wasm_v128_store(dst+24, wasm_i32x4_shuffle(ab1,cd1,2,3,6,7));
}

// JS allocates buffers and checks dimensions before calling this entry.
// Rows are padded to a multiple of four, k to four and n to eight.
__attribute__((export_name("linear")))
void linear(const float *restrict x, const float *restrict w,
            float *restrict y, float *restrict block,
            int rows, int k, int n, int transpose) {
    for (int j = 0; j < n; j += 8) {
        if (transpose) {
            for (int t = 0; t < k; t++) {
                wasm_v128_store(block + 8*t, wasm_v128_load(w + n*t + j));
                wasm_v128_store(block + 8*t + 4, wasm_v128_load(w + n*t + j + 4));
            }
        } else {
            for (int t = 0; t < k; t += 4) {
                pack4(block + 8*t, w + j*k + t, k);
                pack4(block + 8*t + 4, w + (j+4)*k + t, k);
            }
        }
        for (int i = 0; i < rows; i += 4) {
            Vec a0=wasm_f32x4_splat(0), a1=a0, b0=a0, b1=a0, c0=a0, c1=a0, d0=a0, d1=a0;
            const float *r = x + i*k;
            for (int t = 0; t < k; t++, r++) {
                Vec v = wasm_v128_load(block+8*t);
                Vec u = wasm_v128_load(block+8*t+4);
                Vec p = wasm_v128_load32_splat(r);
                a0 = muladd(p,v,a0); a1 = muladd(p,u,a1);
                p = wasm_v128_load32_splat(r+k);
                b0 = muladd(p,v,b0); b1 = muladd(p,u,b1);
                p = wasm_v128_load32_splat(r+2*k);
                c0 = muladd(p,v,c0); c1 = muladd(p,u,c1);
                p = wasm_v128_load32_splat(r+3*k);
                d0 = muladd(p,v,d0); d1 = muladd(p,u,d1);
            }
            float *o = y + n*i + j;
            wasm_v128_store(o,a0);     wasm_v128_store(o+4,a1);
            wasm_v128_store(o+n,b0);   wasm_v128_store(o+n+4,b1);
            wasm_v128_store(o+2*n,c0); wasm_v128_store(o+2*n+4,c1);
            wasm_v128_store(o+3*n,d0); wasm_v128_store(o+3*n+4,d1);
        }
    }
}
