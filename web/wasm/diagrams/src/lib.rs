mod figures;

#[derive(Clone, Copy)]
#[repr(u32)]
pub(crate) enum Color {
    Background,
    Ink,
    Grid,
    Teal,
    Purple,
    Amber,
    Accent,
    Region,
}

#[derive(Clone, Copy)]
#[repr(u32)]
pub(crate) enum Line {
    Solid,
    Dash,
    DashDot,
    Dot,
}

#[derive(Clone, Copy)]
#[repr(u32)]
pub(crate) enum Align {
    Left,
    Center,
    Right,
}

// The browser supplies only the drawing primitives. Figure geometry, samples,
// and order of operations stay in Rust.
#[link(wasm_import_module = "canvas")]
unsafe extern "C" {
    fn canvas_begin();
    fn canvas_move_to(x: f64, y: f64);
    fn canvas_line_to(x: f64, y: f64);
    fn canvas_close();
    fn canvas_fill(color: u32);
    fn canvas_stroke(color: u32, width: f64, line: u32);
    fn canvas_rect(x: f64, y: f64, width: f64, height: f64);
    fn canvas_circle(x: f64, y: f64, radius: f64);
    fn canvas_text(
        value: *const u8,
        length: usize,
        x: f64,
        y: f64,
        size: f64,
        color: u32,
        align: u32,
    );
}

pub(crate) fn begin() {
    unsafe { canvas_begin() }
}

pub(crate) fn move_to(x: f64, y: f64) {
    unsafe { canvas_move_to(x, y) }
}

pub(crate) fn line_to(x: f64, y: f64) {
    unsafe { canvas_line_to(x, y) }
}

pub(crate) fn close() {
    unsafe { canvas_close() }
}

pub(crate) fn fill(color: Color) {
    unsafe { canvas_fill(color as u32) }
}

pub(crate) fn stroke(color: Color, width: f64, line: Line) {
    unsafe { canvas_stroke(color as u32, width, line as u32) }
}

pub(crate) fn rect(x: f64, y: f64, width: f64, height: f64) {
    unsafe { canvas_rect(x, y, width, height) }
}

pub(crate) fn circle(x: f64, y: f64, radius: f64) {
    unsafe { canvas_circle(x, y, radius) }
}

pub(crate) fn text(label: &str, x: f64, y: f64, size: f64, color: Color, align: Align) {
    // The host reads the label synchronously while its borrowed slice is valid.
    unsafe {
        canvas_text(
            label.as_ptr(),
            label.len(),
            x,
            y,
            size,
            color as u32,
            align as u32,
        )
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn draw_diagram(id: u32) -> u32 {
    u32::from(figures::draw(id))
}
