//! One Wasm instance per dedicated worker. No WASI, host callbacks, or unsafe code.
//! Same cyclic Jacobi rotations, threshold and ascending order as lattice-math.mjs.
//! The FFI exposes an owned contiguous allocation, never a JS-supplied pointer.
#![forbid(unsafe_op_in_unsafe_fn)]
use std::cell::RefCell;

const LIMIT: usize = 384;
thread_local! {
    static BUFFER: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
}

fn required(n: usize, vectors: u32) -> Option<usize> {
    if n == 0 || n > LIMIT || vectors > 1 {
        return None;
    }
    Some(n + (2 + 4 * vectors as usize) * n * n)
}

// Layout: input real and imaginary parts, sorted values, interleaved eigenvectors
// (one column per mode), and two temporary arrays for vector accumulation.
#[no_mangle]
pub extern "C" fn prepare(n: usize, vectors: u32) -> *mut f64 {
    let Some(size) = required(n, vectors) else { return std::ptr::null_mut() };
    BUFFER.with(|cell| {
        let mut buf = cell.borrow_mut();
        if buf.len() < size { buf.resize(size, 0.0); }
        buf.as_mut_ptr()
    })
}

#[inline]
fn hypot(x: f64, y: f64) -> f64 {
    let hi = x.abs().max(y.abs());
    if hi == 0.0 { return 0.0; }
    let r = x.abs().min(y.abs()) / hi;
    hi * (1.0 + r * r).sqrt()
}

#[inline(always)]
fn rotate(a: &mut [f64], b: &mut [f64], i: usize, j: usize, c: f64, u: f64, w: f64) {
    let (ar, ai, br, bi) = (a[i], b[i], a[j], b[j]);
    a[i] = c * ar - u * br - w * bi;
    b[i] = c * ai - u * bi + w * br;
    a[j] = c * br + u * ar - w * ai;
    b[j] = c * bi + u * ai + w * ar;
}

fn jacobi<const V: bool>(buf: &mut [f64], n: usize) -> u32 {
    let len = n * n;
    let (a, rest) = buf.split_at_mut(len);
    let (b, rest) = rest.split_at_mut(len);
    let (values, rest) = rest.split_at_mut(n);
    let (out, work) = rest.split_at_mut(if V { 2 * len } else { 0 });
    let (vr, vi) = work.split_at_mut(if V { len } else { 0 });
    let mut largest: f64 = 0.0;
    for i in 0..len {
        if !a[i].is_finite() || !b[i].is_finite() { return 2; }
        largest = largest.max(a[i].abs()).max(b[i].abs());
    }
    if V {
        vr.fill(0.0);
        vi.fill(0.0);
        for i in 0..n { vr[i * n + i] = 1.0; }
    }
    let tol = 1.5e-14 * largest;
    let mut done = false;
    for _ in 0..60 {
        let mut changed = false;
        for p in 0..n {
            let pp = p * n + p;
            for q in p + 1..n {
                let (qq, pq) = (q * n + q, p * n + q);
                let (x, y) = (a[pq], b[pq]);
                let r = (x * x + y * y).sqrt();
                if r <= tol { continue; }
                let delta = (a[qq] - a[pp]) * 0.5;
                let t = (if delta < 0.0 { -r } else { r }) / (delta.abs() + hypot(delta, r));
                let c = 1.0 / (1.0 + t * t).sqrt();
                let (u, w) = (c * t * x / r, c * t * y / r);
                changed = true;
                a[pp] -= t * r;
                a[qq] += t * r;
                a[pq] = 0.0;
                a[q * n + p] = 0.0;
                b[pq] = 0.0;
                b[q * n + p] = 0.0;
                for k in 0..n {
                    let (i, j) = (k * n + p, k * n + q);
                    if k != p && k != q {
                        rotate(a, b, i, j, c, u, w);
                        a[p * n + k] = a[i];
                        b[p * n + k] = -b[i];
                        a[q * n + k] = a[j];
                        b[q * n + k] = -b[j];
                    }
                    if V { rotate(vr, vi, i, j, c, u, w); }
                }
            }
        }
        if !changed { done = true; break; }
    }
    if !done { return 3; }
    let mut order = [0usize; LIMIT];
    for i in 0..n {
        let v = a[i * n + i];
        if !v.is_finite() { return 3; }
        let mut j = i;
        while j > 0 && values[j - 1] > v {
            values[j] = values[j - 1];
            order[j] = order[j - 1];
            j -= 1;
        }
        values[j] = v;
        order[j] = i;
    }
    if V {
        for i in 0..n {
            for j in 0..n {
                out[2 * (i * n + j)] = vr[j * n + order[i]];
                out[2 * (i * n + j) + 1] = vi[j * n + order[i]];
            }
        }
    }
    0
}

#[no_mangle]
pub extern "C" fn run(n: usize, vectors: u32) -> u32 {
    let Some(len) = required(n, vectors) else { return 1 };
    BUFFER.with(|cell| {
        let mut buf = cell.borrow_mut();
        if buf.len() < len { return 1; }
        let work = &mut buf[..len];
        if vectors == 1 { jacobi::<true>(work, n) } else { jacobi::<false>(work, n) }
    })
}
