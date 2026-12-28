// Isolated benchmark only. No FFI into a desktop process or model dependencies.
// rustc --edition 2021 --target wasm32-unknown-unknown --crate-type cdylib -O \
//   -C panic=abort -C lto=fat -C codegen-units=1 -C strip=symbols neighbor_filter.rs -o neighbor_filter.wasm
const CAPACITY: usize = 65_536;
static mut POINTS: [[f64; 3]; CAPACITY] = [[0.0; 3]; CAPACITY];
static mut KEPT: [u32; CAPACITY] = [0; CAPACITY];

#[no_mangle]
pub extern "C" fn points() -> *mut [f64; 3] {
    std::ptr::addr_of_mut!(POINTS).cast()
}

#[no_mangle]
pub extern "C" fn kept() -> *mut u32 {
    std::ptr::addr_of_mut!(KEPT).cast()
}

// The harness owns a single wasm32 instance. No callbacks, threads or resizing
// occur between filling POINTS and reading the compacted indices in KEPT.
#[no_mangle]
pub extern "C" fn select(count: usize, center: usize, side: f64, cutoff: f64) -> usize {
    assert!(count <= CAPACITY && center < count);
    let margin = cutoff + 64.0 * f64::EPSILON * side;
    let far = side - margin;
    let src = points();
    let dst = kept();
    let origin = unsafe { *src.add(center) };
    let mut n = 0;
    for i in 0..count {
        let point = unsafe { *src.add(i) };
        let [x, y, z] = std::array::from_fn(|k| (point[k] - origin[k]).abs());
        if x <= side && y <= side && z <= side
            && ((x > margin && x < far) || (y > margin && y < far) || (z > margin && z < far))
        {
            continue;
        }
        unsafe { *dst.add(n) = i as u32 };
        n += 1;
    }
    n
}
