//! Offline distance, correlation, crystal order and strain kernels for trajectory analysis.
//! Build with tools/build_trajectory_kernel.mjs. This module has no imports.
#![no_std]

use core::ptr::addr_of_mut;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

const CAPACITY: usize = 8192;
const OUTSIDE: u8 = 0;
const INSIDE: u8 = 1;
const BETWEEN: u8 = 2;
const EXACT: u8 = 3;
static mut DELTAS: [[f64; 3]; CAPACITY] = [[0.0; 3]; CAPACITY];
// Every requested element is overwritten before the host reads it.
static mut BANDS: [u8; CAPACITY] = [0; CAPACITY];

#[no_mangle]
pub extern "C" fn deltas() -> *mut [f64; 3] {
    addr_of_mut!(DELTAS).cast()
}

#[no_mangle]
pub extern "C" fn bands() -> *mut u8 {
    addr_of_mut!(BANDS).cast()
}

#[no_mangle]
pub extern "C" fn capacity() -> usize {
    CAPACITY
}

// Only the magnitude is needed, so no choice of image at a half-box tie
// affects the answer. A zero period denotes a nonperiodic direction.
#[inline(always)]
fn component(d: f64, period: f64) -> f64 {
    let x = d.abs();
    if period == 0.0 || x <= period * 0.5 {
        return x;
    }
    if x <= period {
        return period - x;
    }
    // Preserve the original solver's image range and validity checks.
    f64::NAN
}

// Cache both guarded radii once per chunk. This widens only the interval
// sent back to the exact solver, never the user's physical thresholds.
struct BandLimits {
    inside: f64,
    above_inner: f64,
    below_outer: f64,
    outside: f64,
}

impl BandLimits {
    fn new(inner: f64, outer: f64, margin: f64) -> Self {
        let down = 1.0 - 1e-12;
        let up = 1.0 + 1e-12;
        Self {
            inside: square(inner - margin) * down,
            above_inner: square(inner + margin) * up,
            below_outer: square(outer - margin) * down,
            outside: square(outer + margin) * up,
        }
    }

    #[inline(always)]
    fn band(&self, r2: f64) -> u8 {
        if !r2.is_finite() {
            EXACT
        } else if r2 > self.outside {
            OUTSIDE
        } else if r2 < self.inside {
            INSIDE
        } else if r2 > self.above_inner && r2 < self.below_outer {
            BETWEEN
        } else {
            EXACT
        }
    }
}

// Input is a contiguous prefix of raw displacements in Å.
#[no_mangle]
pub extern "C" fn classify(n: usize, a: f64, b: f64, c: f64, inner: f64, outer: f64) -> usize {
    if n > CAPACITY || !(inner >= 1e-90 && inner < outer && outer <= 1e90) {
        return 0;
    }
    let limits = BandLimits::new(inner, outer, 0.0);
    let src = deltas();
    let dst = bands();
    for i in 0..n {
        // SAFETY: the fixed buffers are disjoint. Each instance is private
        // to one synchronous host call, with no threads or callbacks.
        let [dx, dy, dz] = unsafe { *src.add(i) };
        let x = component(dx, a);
        let y = component(dy, b);
        let z = component(dz, c);
        let r2 = x * x + y * y + z * z;
        let band = limits.band(r2);
        unsafe { *dst.add(i) = band };
    }
    n
}

// The host packs one block of rows followed by one block of columns. Each
// result word contains two local indices, a half-bin index and one cutoff
// bit. Distant pairs produce no word. Code 0xffff asks for exact evaluation
// of a pair near an edge, shell center, cutoff or the inclusive endpoint.
const RDF_EXACT: u16 = 0xffff;
const RDF_WITHIN_CUTOFF: u16 = 1 << 11;
static mut RDF_CODES: [u32; CAPACITY] = [0; CAPACITY];

#[no_mangle]
pub extern "C" fn rdf_codes() -> *mut u32 {
    addr_of_mut!(RDF_CODES).cast()
}

#[inline(always)]
fn square(x: f64) -> f64 {
    x * x
}

#[no_mangle]
pub extern "C" fn rdf_bins(
    rows: usize, cols: usize, diagonal: bool, a: f64, b: f64, c: f64,
    bins: usize, range: f64, cutoff: f64, guard: f64,
) -> i32 {
    rdf_tile(rows, cols, diagonal, bins, range, cutoff, guard, 0, |x,y,z| {
        square(component(x, a)) + square(component(y, b)) + square(component(z, c))
    })
}

#[no_mangle]
pub extern "C" fn tilted_rdf_bins(
    rows: usize, cols: usize, diagonal: bool, mask: u32,
    bins: usize, range: f64, cutoff: f64, guard: f64,
) -> i32 {
    // SAFETY: DELTAS contains CAPACITY triples. The header is read-only
    // and the first atom follows it, at triple SLAB_WORDS / 3.
    let header = unsafe { &*deltas().cast::<[f64; SLAB_WORDS]>() };
    let Some(slabs) = Slabs::read(header, mask) else { return -1; };
    rdf_tile(rows, cols, diagonal, bins, range, cutoff, guard, SLAB_WORDS / 3, |x,y,z| {
        match slabs.project::<true>([x, y, z], range + guard) {
            SlabHit::Outside => f64::MAX,
            SlabHit::Ambiguous => f64::NAN,
            SlabHit::Single(r2, _) => r2,
        }
    })
}

// Keep half-bin, cutoff and inclusive-endpoint decisions identical for
// both cell types. NaN means the host must resolve this original pair.
fn rdf_tile(
    rows: usize, cols: usize, diagonal: bool, bins: usize, range: f64, cutoff: f64,
    guard: f64, offset: usize, distance_sq: impl Fn(f64, f64, f64) -> f64,
) -> i32 {
    if !(1..=256).contains(&rows) || !(1..=256).contains(&cols)
        || rows * cols > CAPACITY || (diagonal && rows != cols)
        || !(8..=1000).contains(&bins)
        || !(range >= 1e-90 && range <= 1e90 && cutoff > 0.0 && cutoff <= range)
    {
        return -1;
    }
    let half = 0.5 * (range / bins as f64);
    if !(guard >= 1e-12 * range && guard < half * 0.5) {
        return -1;
    }
    let outside = square(range + guard);
    let cutoff_high = square(cutoff + guard);
    let cutoff_low = square((cutoff - guard).max(0.0));
    // SAFETY: offset is 0 or 8. At most 512 atom triples follow it.
    let src = unsafe { deltas().add(offset) };
    let dst = rdf_codes();
    let mut count = 0;
    for i in 0..rows {
        // Both input blocks are read-only throughout this scan.
        let [x, y, z] = unsafe { *src.add(i) };
        let start = if diagonal { i + 1 } else { 0 };
        for j in start..cols {
            let [u, v, w] = unsafe { *src.add(rows + j) };
            let r2 = distance_sq(x - u, y - v, z - w);
            if r2.is_finite() && r2 > outside {
                continue;
            }
            let code = if !r2.is_finite() || (r2 >= cutoff_low && r2 <= cutoff_high) {
                RDF_EXACT
            } else {
                // Search no more than 2000 half bins without host imports.
                let (mut lo, mut hi) = (0, bins * 2);
                while hi - lo > 1 {
                    let mid = (hi + lo) / 2;
                    if r2 < square(mid as f64 * half) {
                        hi = mid;
                    } else {
                        lo = mid;
                    }
                }
                if (lo > 0 && r2 <= square(lo as f64 * half + guard))
                    || r2 >= square(hi as f64 * half - guard)
                {
                    RDF_EXACT
                } else {
                    lo as u16 | if r2 < cutoff_low { RDF_WITHIN_CUTOFF } else { 0 }
                }
            };
            // SAFETY: at most rows * cols words; each index fits in 8 bits.
            let word = ((i as u32) << 24) | ((j as u32) << 16) | u32::from(code);
            unsafe { *dst.add(count) = word };
            count += 1;
        }
    }
    count as i32
}

// Compact a stable list of possible graph edges. Low 13 bits = input row,
// bit 13 = unambiguous single image. The next three two-bit fields hold
// Cartesian translations in positive box lengths (0 none, 1 minus, 2 plus).
// Without bit 13 the host must enumerate ALL images, not just the nearest.
// Reuse the existing input/output scratch; a row is (dx, dy, dz, cutoff).
#[inline(always)]
fn translation(d: f64, period: f64) -> u32 {
    if period == 0.0 || d.abs() <= period * 0.5 {
        0
    } else if d > 0.0 {
        1
    } else {
        2
    }
}

#[no_mangle]
pub extern "C" fn contact_candidates(n: usize, a: f64, b: f64, c: f64) -> i32 {
    if n > CAPACITY * 3 / 4 || [a, b, c].iter().any(|&side|
        side != 0.0 && !(1e-90..=1e90).contains(&side)) {
        return -1;
    }
    let src = deltas().cast::<[f64; 4]>();
    let dst = rdf_codes();
    let mut unique = f64::INFINITY;
    for side in [a, b, c] {
        if side > 0.0 {
            unique = unique.min(side * 0.5 * (1.0 - 1e-12));
        }
    }
    let mut count = 0;
    for i in 0..n {
        // SAFETY: the scratch contains CAPACITY * 3 doubles with the same
        // alignment as [f64; 4]. count <= i < n and the output is disjoint.
        let [dx, dy, dz, cutoff] = unsafe { *src.add(i) };
        let r2 = square(component(dx, a)) + square(component(dy, b)) + square(component(dz, c));
        // Never hide a diagnostic from the exact solver on extreme input.
        // One crossed box is safe. Larger offsets return NaN from component().
        let mut code = i as u32;
        if (1e-90..=1e90).contains(&cutoff) && r2 <= 1e180 {
            if r2 > square(cutoff) * (1.0 + 1e-12) {
                continue;
            }
            if cutoff < unique && r2 < square(cutoff) * (1.0 - 1e-12) {
                code |= (1 << 13) | (translation(dx, a) << 14)
                    | (translation(dy, b) << 16) | (translation(dz, c) << 18);
            }
        }
        unsafe { *dst.add(count) = code };
        count += 1;
    }
    count as i32
}

// A local shell has 12 or 14 members for the CNA templates in this
// workbench. Bit i denotes member i. The shared neighbors of a bond
// must form the required graph, not just have the right edge count.
#[inline]
fn signature(graph: &[u16; 14], common: u16) -> u32 {
    let n = common.count_ones();
    if !(4..=6).contains(&n) {
        return 0;
    }
    let mut vertices = common;
    let (mut bonds, mut min_degree, mut max_degree) = (0, 14, 0);
    while vertices != 0 {
        let v = vertices.trailing_zeros() as usize;
        vertices &= vertices - 1;
        let d = (graph[v] & common).count_ones();
        bonds += d;
        min_degree = min_degree.min(d);
        max_degree = max_degree.max(d);
    }
    if n == 4 && bonds == 4 {
        return if max_degree == 1 { 421 } else { 422 };
    }
    if min_degree != 2 || max_degree != 2 {
        return 0;
    }
    // A six-member shell may contain two disjoint triangles.
    let mut reached = common & common.wrapping_neg();
    let mut active = reached;
    while active != 0 {
        let v = active.trailing_zeros() as usize;
        active &= active - 1;
        let added = graph[v] & common & !reached;
        reached |= added;
        active |= added;
    }
    if reached == common { n * 111 } else { 0 }
}

fn classify_shell(graph: &[u16; 14], n: usize) -> i32 {
    if n != 12 && n != 14 {
        return 0;
    }
    let (mut f421, mut f422, mut f444, mut f555, mut f666) = (0, 0, 0, 0, 0);
    for &row in &graph[..n] {
        match signature(graph, row) {
            421 => f421 += 1,
            422 => f422 += 1,
            444 => f444 += 1,
            555 => f555 += 1,
            666 => f666 += 1,
            _ => return 0,
        }
    }
    // 0 other, 1 FCC, 2 HCP, 3 BCC, 4 icosahedral.
    if n == 14 {
        return if f444 == 6 && f666 == 8 { 3 } else { 0 };
    }
    if f421 == 12 {
        1
    } else if f421 == 6 && f422 == 6 {
        2
    } else if f555 == 12 {
        4
    } else {
        0
    }
}

// Input is a shell in its original traversal order, each [x, y, z, r] in
// the same length unit. The host computed r while building the shell.
// Use the same order of IEEE operations as the scalar JS implementation.
// Return the two Q sums in the first two slots only AFTER reading all
// members. The host applies the final square root, clamp and division.
#[no_mangle]
pub extern "C" fn local_order(n: usize, cutoff: f64) -> i32 {
    if n == 0 || n > 120 || !cutoff.is_finite() || cutoff <= 0.0 {
        return -1;
    }
    let src = deltas().cast::<[f64; 4]>();
    let mut graph = [0u16; 14];
    let (mut q4, mut q6) = (n as f64, n as f64);
    let classify = n == 12 || n == 14;
    let limit = square(cutoff);
    for i in 0..n {
        // SAFETY: at most 120 * 4 doubles, aligned as f64 in DELTAS.
        let [x, y, z, r] = unsafe { *src.add(i) };
        if !r.is_finite() || r <= 0.0 || !(x.is_finite() && y.is_finite() && z.is_finite()) {
            return -1;
        }
        for j in 0..i {
            let [u, v, w, d] = unsafe { *src.add(j) };
            if classify && square(x - u) + square(y - v) + square(z - w) <= limit {
                graph[i] |= 1 << j;
                graph[j] |= 1 << i;
            }
            let c = (x * u + y * v + z * w) / (r * d);
            if !c.is_finite() {
                return -1;
            }
            let t = square(c).min(1.0);
            q4 += ((35.0 * t - 30.0) * t + 3.0) / 4.0;
            q6 += (((231.0 * t - 315.0) * t + 105.0) * t - 5.0) / 8.0;
        }
    }
    // SAFETY: the dedicated scratch has no outstanding reads at this point.
    unsafe { *src = [q4, q6, 0.0, 0.0] };
    classify_shell(&graph, n)
}

// Each reference vector is brought into the current cell before adding
// relative motion. Preserve the original scale, basis order and rounding.
#[inline]
fn carry_bond(buf: &[f64], v: [f64; 3]) -> [f64; 3] {
    let scale = buf[18];
    if scale == 0.0 {
        return v;
    }
    let [x, y, z] = v.map(|d| d / scale);
    let dot = |i: usize| buf[i] * x + buf[i + 1] * y + buf[i + 2] * z;
    let (a, b, c) = (dot(0), dot(3), dot(6));
    let project = |i: usize| 0.0 + (buf[9 + i] * a + buf[12 + i] * b + buf[15 + i] * c);
    [project(0), project(1), project(2)]
}

// Reserve 36 words for the transform and results. Each of the next n rows
// holds a reference bond xyz and relative displacement xyz. Overwrite only
// this scratch, never the reference graph or frame. A zero return asks the
// caller to repeat the complete site with the original image solver and fit.
#[no_mangle]
pub extern "C" fn fit_strain(n: usize) -> i32 {
    if !(3..=120).contains(&n) {
        return 0;
    }
    // SAFETY: 36 + 6 * 120 doubles fit in DELTAS. No callbacks or other
    // mutable accesses to this instance's private storage during this call.
    let buf = unsafe { &mut *deltas().cast::<[f64; CAPACITY * 3]>() };
    if !buf[..22].iter().all(|x| x.is_finite()) || buf[18..22].iter().any(|&x| x < 0.0) {
        return 0;
    }
    let mut normal = [0.0; 9];
    let mut product = [0.0; 9];
    for i in 0..n {
        let k = 36 + i * 6;
        let v = [buf[k], buf[k + 1], buf[k + 2]];
        let prediction = carry_bond(buf, v);
        for a in 0..3 {
            let side = buf[19 + a];
            let mut d = buf[k + 3 + a];
            if side > 0.0 {
                // Only diagonal periodic axes get a nonzero side. Stay
                // strictly away from half-box ties, even for reversed axes.
                if d > side * 0.5 {
                    d -= side;
                } else if d < -side * 0.5 {
                    d += side;
                }
                if d.abs() >= side * 0.49 {
                    return 0;
                }
            }
            let w = prediction[a] + d;
            if !w.is_finite() {
                return 0;
            }
            buf[k + 3 + a] = w;
            for b in 0..3 {
                normal[a * 3 + b] += v[a] * v[b];
                product[a * 3 + b] += w * v[b];
            }
        }
    }
    let [a, b, c, _, d, e, _, _, f] = normal;
    let (xx, xy, xz) = (d * f - e * e, c * e - b * f, b * e - c * d);
    let determinant = a * xx + b * xy + c * xz;
    if !(determinant.is_finite() && determinant > 0.0) {
        return 0;
    }
    let scale = a.max(d).max(f);
    let yz = b * c - a * e;
    let inverse = [xx, xy, xz, xy, a * f - c * c, yz, xz, yz, a * d - b * b]
        .map(|value| value / determinant);
    let mut m = [0.0; 9];
    let mut largest = 1.0_f64;
    for a in [0, 3, 6] {
        for b in 0..3 {
            m[a + b] = product[a] * inverse[b] + product[a + 1] * inverse[3 + b]
                + product[a + 2] * inverse[6 + b];
            largest = largest.max(m[a + b].abs());
        }
    }
    let jac = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
        + m[2] * (m[3] * m[7] - m[4] * m[6]);
    if !(jac.is_finite() && jac > 0.0) {
        return 0;
    }
    let green = |i: usize, j: usize| {
        let dot = m[i] * m[j] + m[i + 3] * m[j + 3] + m[i + 6] * m[j + 6];
        (dot - if i == j { 1.0 } else { 0.0 }) / 2.0
    };
    let (exx, eyy, ezz) = (green(0, 0), green(1, 1), green(2, 2));
    let (exy, exz, eyz) = (green(0, 1), green(0, 2), green(1, 2));
    let shear_sq = square(exy) + square(exz) + square(eyz)
        + (square(exx - eyy) + square(eyy - ezz) + square(ezz - exx)) / 6.0;
    let mut d2 = 0.0;
    for i in 0..n {
        let k = 36 + i * 6;
        let error = |a: usize| {
            let r = a * 3;
            square(m[r] * buf[k] + m[r + 1] * buf[k + 1] + m[r + 2] * buf[k + 2] - buf[k + 3 + a])
        };
        d2 += error(0) + error(1) + error(2);
    }
    // Keep both original determinant thresholds (including **3) and the
    // final square root in the host, exactly as in the scalar implementation.
    buf[22..36].copy_from_slice(&[
        shear_sq, (exx + eyy + ezz) / 3.0, jac - 1.0, d2, exx, eyy, ezz, exy, exz, eyz,
        determinant, scale, jac, largest,
    ]);
    1
}

// The first 24 doubles store the three normalized reciprocal rows, the
// original lattice rows, the reciprocal row norms, and the length scale.
// Contact, RDF and distance-band batches share this header layout.
const SLAB_WORDS: usize = 24;

struct Slabs<'a> {
    header: &'a [f64],
    mask: u32,
    inverse_scale: f64,
}

enum SlabHit {
    Outside,
    Ambiguous,
    Single(f64, u32),
}

impl<'a> Slabs<'a> {
    fn read(header: &'a [f64], mask: u32) -> Option<Self> {
        let scale = header[21];
        if !(1..=7).contains(&mask) || !(1e-90..=1e90).contains(&scale)
            || !header[..18].iter().all(|x| x.is_finite())
            || !header[18..21].iter().all(|&r| r > 0.0 && r <= 8.0)
        {
            return None;
        }
        // Reuse one reciprocal per tile. The projection guard also covers
        // the extra rounding of the scaled components.
        Some(Self { header, mask, inverse_scale: scale.recip() })
    }

    // Translation adds integers to fractional coordinates. A ball of radius
    // cutoff projects to an interval on each reciprocal row. Only use a
    // shifted distance when each periodic interval contains exactly one
    // integer. Rounding fractional coordinates alone fails on skew cells.
    #[inline(always)]
    fn project<const UNIQUE: bool>(&self, mut delta: [f64; 3], cutoff: f64) -> SlabHit {
        let buf = self.header;
        let [x, y, z] = delta.map(|d| d * self.inverse_scale);
        let r = cutoff * self.inverse_scale;
        if !((1e-90..=1e90).contains(&cutoff) && (1e-9..=3.0).contains(&r)
            && x.abs() <= 3.0 && y.abs() <= 3.0 && z.abs() <= 3.0)
        {
            return SlabHit::Ambiguous;
        }
        let mut bits = 0;
        let mut unique = true;
        for j in 0..3 {
            let row = 3 * j;
            let f = buf[row] * x + buf[row + 1] * y + buf[row + 2] * z;
            let width = buf[18 + j] * r + 65536.0 * f64::EPSILON;
            if self.mask & (1 << j) == 0 {
                if f.abs() > width {
                    return SlabHit::Outside;
                }
            } else if f.abs() >= 1.5 || (!UNIQUE && width >= 0.5) {
                // Large offsets or a possible second image require full
                // enumeration unless another slab excludes this pair.
                unique = false;
            } else {
                let shift = translation(f, 1.0);
                let d = if shift == 0 { f.abs() } else { (f.abs() - 1.0).abs() };
                if d > width {
                    return SlabHit::Outside;
                }
                // The sphere may reach beyond half a cell height.
                // There the next integer is at distance 1 - d. Keep ties
                // and their rounding neighborhood for the reference solver.
                if UNIQUE && 1.0 - d <= width {
                    unique = false;
                }
                if shift != 0 {
                    bits |= shift << (2 * j);
                    let sign = if shift == 1 { -1.0 } else { 1.0 };
                    for axis in 0..3 {
                        delta[axis] += sign * buf[9 + row + axis];
                    }
                }
            }
        }
        if !unique {
            return SlabHit::Ambiguous;
        }
        SlabHit::Single(square(delta[0]) + square(delta[1]) + square(delta[2]), bits)
    }
}

// A nonzero lattice translation projects to at least one nonzero integer
// on a periodic reciprocal row. A ball strictly inside half the shortest
// such height can contain at most one image. Only certify a step in that
// ball. Keep ties, longer jumps and large offsets for the full solver.
#[no_mangle]
pub extern "C" fn motion_shifts(n: usize, mask: u32, radius: f64) -> usize {
    if n == 0 || n > CAPACITY - SLAB_WORDS / 3 || !(radius >= 1e-90 && radius <= 1e90) {
        return 0;
    }
    // SAFETY: the header and n displacement triples fit in DELTAS.
    // The output occupies a separate, fixed-length buffer.
    let buf = unsafe { &*deltas().cast::<[f64; CAPACITY * 3]>() };
    let Some(slabs) = Slabs::read(&buf[..SLAB_WORDS], mask) else { return 0; };
    let dst = bands();
    let limit = square(radius);
    for i in 0..n {
        let k = SLAB_WORDS + 3 * i;
        let [x, y, z] = [buf[k], buf[k + 1], buf[k + 2]];
        // Most particles do not cross a face. The unshifted displacement
        // has the same uniqueness guarantee and needs no reciprocal transform.
        let code = if square(x) + square(y) + square(z) < limit {
            0
        } else {
            match slabs.project::<false>([x, y, z], radius) {
                SlabHit::Single(r2, shift) if r2 < limit => shift as u8,
                _ => 64, // six bits encode three signed translations
            }
        };
        unsafe { *dst.add(i) = code };
    }
    n
}

// A single image inside the outer search radius also proves that no
// other translation can contribute to a coordination count. For shell
// residence we only need its band; crossings are measured on the host.
#[no_mangle]
pub extern "C" fn tilted_classify(n: usize, mask: u32, inner: f64, outer: f64) -> usize {
    if n > CAPACITY - SLAB_WORDS / 3 || !(inner >= 1e-90 && inner < outer && outer <= 1e90) {
        return 0;
    }
    // SAFETY: the header and all n displacement triples fit in DELTAS,
    // and BANDS is a separate fixed buffer with at least n elements.
    let buf = unsafe { &*deltas().cast::<[f64; CAPACITY * 3]>() };
    let Some(slabs) = Slabs::read(&buf[..SLAB_WORDS], mask) else { return 0; };
    // Include cancellation from a lattice translation in the uncertainty
    // band, even when the physical radius is small compared to the cell.
    let margin = 256.0 * f64::EPSILON * buf[21];
    if inner <= margin || outer * slabs.inverse_scale < 1e-9 || outer * slabs.inverse_scale > 3.0 {
        return 0;
    }
    let limits = BandLimits::new(inner, outer, margin);
    let dst = bands();
    for i in 0..n {
        let k = SLAB_WORDS + 3 * i;
        let delta = [buf[k], buf[k + 1], buf[k + 2]];
        let band = match slabs.project::<true>(delta, outer + margin) {
            SlabHit::Outside => OUTSIDE,
            SlabHit::Single(r2, _) => limits.band(r2),
            SlabHit::Ambiguous => EXACT,
        };
        unsafe { *dst.add(i) = band };
    }
    n
}

#[no_mangle]
pub extern "C" fn tilted_contacts(n: usize, mask: u32) -> i32 {
    if n > (CAPACITY * 3 - SLAB_WORDS) / 4 {
        return -1;
    }
    // SAFETY: the full header and n four-word rows fit in DELTAS. At most
    // n <= CAPACITY result codes are written to a separate scratch array.
    let buf = unsafe { &*deltas().cast::<[f64; CAPACITY * 3]>() };
    let Some(slabs) = Slabs::read(&buf[..SLAB_WORDS], mask) else { return -1; };
    let dst = rdf_codes();
    let mut count = 0;
    for i in 0..n {
        let k = SLAB_WORDS + i * 4;
        let cutoff = buf[k + 3];
        let mut record = i as u32;
        match slabs.project::<false>([buf[k], buf[k + 1], buf[k + 2]], cutoff) {
            SlabHit::Outside => continue,
            SlabHit::Ambiguous => {}
            SlabHit::Single(r2, bits) => {
                if r2 > square(cutoff) * (1.0 + 1e-12) {
                    continue;
                }
                if r2 < square(cutoff) * (1.0 - 1e-12) {
                    record |= (1 << 13) | (bits << 14);
                }
            }
        }
        unsafe { *dst.add(count) = record };
        count += 1;
    }
    count as i32
}

// The scan has finished writing displacements before it reuses DELTAS here.
// For n padded samples the host supplies n/2 cosines, n/2 sines and n real
// inputs in that order. No new Wasm memory or host calls are needed.
#[no_mangle]
pub extern "C" fn lag_sums(n: usize) -> usize {
    if n < 2 || n > CAPACITY || !n.is_power_of_two() {
        return 0;
    }
    // SAFETY: the fixed [f64; 3] rows are contiguous, n <= CAPACITY. A
    // scan owns this instance and the host cannot re-enter during a call.
    let work = unsafe { core::slice::from_raw_parts_mut(deltas().cast::<f64>(), 3 * n) };
    let (angles, data) = work.split_at_mut(n);
    let (cosine, sine) = angles.split_at(n / 2);
    let (real, imag) = data.split_at_mut(n);
    for inverse in [false, true] {
        imag.fill(0.0);
        // Both transforms start from real data, so there is no imaginary
        // permutation. The second one acts on the squared magnitudes.
        // Increment the bit-reversed counter: flip its leading ones and
        // the next zero. For 0 < i < n at most log2(n) bits are changed.
        let mut j = 0;
        for i in 1..n {
            j ^= n - ((n / 2) >> i.trailing_zeros());
            if j > i {
                real.swap(i, j);
            }
        }
        let mut width = 2;
        while width <= n {
            let half = width / 2;
            let step = n / width;
            for (r, q) in real.chunks_exact_mut(width).zip(imag.chunks_exact_mut(width)) {
                let (lr, rr) = r.split_at_mut(half);
                let (li, ri) = q.split_at_mut(half);
                for i in 0..half {
                    let phase = i * step;
                    let c = cosine[phase];
                    let s = if inverse { sine[phase] } else { -sine[phase] };
                    let x = c * rr[i] - s * ri[i];
                    let y = s * rr[i] + c * ri[i];
                    rr[i] = lr[i] - x;
                    ri[i] = li[i] - y;
                    lr[i] += x;
                    li[i] += y;
                }
            }
            width *= 2;
        }
        if !inverse {
            for i in 0..n {
                real[i] = real[i] * real[i] + imag[i] * imag[i];
            }
        }
    }
    n
}
