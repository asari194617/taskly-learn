use super::{Point, arrow_head, box_fill, marker, path, segment};
use crate::{
    Align,
    Color::{self, *},
    Line, begin, circle, close, fill, rect, stroke, text,
};
use std::f64::consts::{PI, TAU};

pub(super) fn draw(id: u32) -> bool {
    let diagram: fn() = match id {
        11 => field_lines,
        12 => charge,
        13 => drift,
        14 => projection,
        15 => force,
        16 => torque,
        17 => orbit,
        18 => selector,
        19 => element,
        20 => circular_loop,
        21 => parallel,
        22 => wire,
        23 => strips,
        24 => capacitor,
        25 => moments,
        26 => || change("Φ"),
        27 => rod,
        28 => || change("I"),
        29 => energy,
        30 => coax,
        _ => return false,
    };
    if id != 11 {
        box_fill(0., 0., 720., 340., Background);
    }
    diagram();
    true
}

// Positive y points down on the canvas. Use a dot for vectors coming
// out of the page and a cross for vectors going into the page.
fn label(s: &str, x: f64, y: f64, color: Color) {
    text(s, x, y, 30., color, Align::Center);
}

fn line(a: Point, b: Point, color: Color) {
    segment(a, b, color, 4., Line::Solid);
}

fn guide(a: Point, b: Point) {
    segment(a, b, Ink, 2., Line::Dash);
}

fn vector(a: Point, b: Point, color: Color) {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let scale = 20. / dx.hypot(dy);
    let (u, v) = (dx * scale, dy * scale);
    line(a, (b.0 - u * 0.6, b.1 - v * 0.6), color);
    path(&[
        b,
        (b.0 - u - v * 0.45, b.1 - v + u * 0.45),
        (b.0 - u + v * 0.45, b.1 - v - u * 0.45),
    ]);
    close();
    fill(color);
}

fn ring(x: f64, y: f64, r: f64, color: Color) {
    begin();
    circle(x, y, r);
    stroke(color, 3., Line::Solid);
}

fn cross(x: f64, y: f64, d: f64, color: Color) {
    line((x - d, y - d), (x + d, y + d), color);
    line((x + d, y - d), (x - d, y + d), color);
}

fn normal(x: f64, y: f64, out: bool, color: Color) {
    marker((x, y), 18., Background);
    ring(x, y, 18., color);
    if out {
        marker((x, y), 6., color);
    } else {
        cross(x, y, 8., color);
    }
}

fn arc(center: Point, radii: Point, from: f64, to: f64) {
    let at = |t: f64| (center.0 + radii.0 * t.cos(), center.1 + radii.1 * t.sin());
    begin();
    let (x, y) = at(from);
    crate::move_to(x, y);
    for i in 1..=96 {
        let (x, y) = at(from + (to - from) * f64::from(i) / 96.);
        crate::line_to(x, y);
    }
}

fn field_lines() {
    // Keep the wire to the left of the course mascot.
    for y in [100., 170., 240.] {
        arc((175., y), (155., 53.), PI, TAU);
        stroke(Accent, 6., Line::Dash);
    }
    vector((175., 320.), (175., 14.), Purple);
    for y in [100., 170., 240.] {
        arc((175., y), (155., 53.), 0., PI);
        stroke(Teal, 7., Line::Solid);
        vector((71., y + 40.), (107., y + 49.), Teal);
    }
}

fn axes(vertical: &str, horizontal: &str) {
    vector((108., 268.), (108., 18.), Ink);
    vector((108., 268.), (675., 268.), Ink);
    label(vertical, 175., 30., Ink);
    label(horizontal, 655., 305., Ink);
    label("0", 82., 293., Ink);
}

fn charge() {
    axes("Q (C)", "t (s)");
    for (x, y, t, q) in [(346., 128., "2", "4"), (584., 58., "4", "6")] {
        guide((108., y), (x, y));
        guide((x, y), (x, 268.));
        label(t, x, 300., Ink);
        label(q, 70., y, Ink);
        marker((x, y), 8., Teal);
    }
    segment((108., 268.), (346., 128.), Teal, 7., Line::Solid);
    segment((346., 128.), (584., 58.), Purple, 7., Line::Solid);
    label("A", 192., 170., Teal);
    label("B", 477., 117., Purple);
}

fn drift() {
    box_fill(110., 115., 465., 156., Region);
    for x in [110., 575.] {
        arc((x, 193.), (35., 78.), 0., TAU);
        fill(Region);
        stroke(Teal, 4., Line::Solid);
    }
    for y in [115., 271.] {
        line((110., y), (575., y), Teal);
    }
    for x in [215., 345., 475.] {
        for y in [160., 226.] {
            marker((x, y), 20., Purple);
            line((x - 10., y), (x + 10., y), Background);
        }
    }
    vector((490., 65.), (194., 65.), Purple);
    label("電子", 343., 33., Purple);
    label("A", 575., 194., Ink);
}

fn projection() {
    let origin = (115., 250.);
    guide((480., 64.), (480., 250.));
    vector(origin, (620., 250.), Teal);
    vector(origin, (480., 64.), Purple);
    arc(origin, (84., 84.), -186_f64.atan2(365.), 0.);
    stroke(Ink, 3., Line::Solid);
    label("θ", 238., 221., Ink);
    label("F", 504., 52., Purple);
    label("ℓ", 370., 290., Teal);
}

fn force() {
    for x in [102., 228., 354., 480., 606.] {
        vector((x, 292.), (x, 45.), Teal);
    }
    label("B", 649., 66., Teal);
    vector((228., 168.), (552., 168.), Purple);
    marker((228., 168.), 32., Purple);
    label("+", 228., 167., Background);
    label("v", 531., 136., Purple);
}

fn torque() {
    for y in [60., 170., 280.] {
        vector((58., y), (656., y), Teal);
    }
    label("B", 682., 60., Teal);
    begin();
    rect(215., 60., 290., 220.);
    stroke(Purple, 6., Line::Solid);
    vector((215., 80.), (215., 131.), Purple);
    vector((505., 260.), (505., 209.), Purple);
    label("I", 181., 100., Purple);
    label("I", 539., 239., Purple);
    normal(215., 170., true, Amber);
    normal(505., 170., false, Amber);
    label("F", 175., 137., Amber);
    label("F", 546., 137., Amber);
    label("a", 360., 308., Ink);
}

fn orbit() {
    for x in [76., 166., 554., 644.] {
        for y in [56., 132., 208., 284.] {
            cross(x, y, 10., Teal);
        }
    }
    label("B", 110., 172., Teal);
    ring(343., 170., 130., Ink);
    guide((343., 170.), (473., 170.));
    marker((343., 170.), 6., Ink);
    label("O", 321., 170., Ink);
    label("r", 406., 198., Ink);
    vector((473., 170.), (473., 33.), Purple);
    label("v", 505., 61., Purple);
    marker((473., 170.), 23., Purple);
    label("+", 473., 169., Background);
    label("P", 510., 183., Ink);
}

fn selector() {
    for x in [126., 200., 520., 594.] {
        for y in [100., 170., 240.] {
            cross(x, y, 9., Teal);
        }
    }
    label("B", 68., 100., Teal);
    for (y, s) in [(54., "+"), (286., "−")] {
        line((94., y), (624., y), Ink);
        for x in [130., 220., 310., 400., 490., 580.] {
            label(s, x, if y < 170. { 27. } else { 311. }, Ink);
        }
    }
    vector((656., 95.), (656., 245.), Ink);
    label("E", 688., 170., Ink);
    vector((298., 170.), (298., 70.), Amber);
    vector((298., 170.), (298., 270.), Amber);
    label("磁気力", 384., 96., Amber);
    label("電気力", 384., 248., Amber);
    vector((298., 170.), (481., 170.), Purple);
    marker((298., 170.), 24., Purple);
    label("+", 298., 169., Background);
    label("v", 466., 139., Purple);
}
fn element() {
    vector((55., 249.), (661., 249.), Ink);
    label("I", 636., 215., Ink);
    guide((490., 62.), (490., 249.));
    label("a", 520., 157., Ink);
    let origin = (176., 249.);
    vector(origin, (490., 62.), Teal);
    label("r", 313., 131., Teal);
    label("P", 490., 34., Ink);
    arc(origin, (80., 80.), -187_f64.atan2(314.), 0.);
    stroke(Ink, 3., Line::Solid);
    label("θ", 287., 219., Ink);
    vector(origin, (249., 249.), Purple);
    marker(origin, 7., Purple);
    label("I ds", 209., 291., Purple);
}

fn circular_loop() {
    guide((44., 170.), (675., 170.));
    label("軸", 662., 202., Ink);
    line((182., 65.), (182., 275.), Grid);
    let p = (414., 170.);
    for (y, out, dy) in [(65., true, -113.), (275., false, 113.)] {
        guide((182., y), p);
        normal(182., y, out, Purple);
        label("I", 140., y, Purple);
        vector(p, (465., 170. + dy), Teal);
        label("dB", 514., 170. + dy, Teal);
    }
    marker(p, 7., Ink);
    label("P", 397., 202., Ink);
    label("O", 152., 200., Ink);
}

fn parallel() {
    for (x, s) in [(195., "I₁"), (525., "I₂")] {
        vector((x, 266.), (x, 38.), Purple);
        label(s, x - 38., 59., Purple);
    }
    normal(525., 166., false, Teal);
    label("B₁", 580., 166., Teal);
    guide((195., 290.), (525., 290.));
    label("a", 360., 312., Ink);
}

fn wire() {
    let (x, y) = (343., 170.);
    marker((x, y), 140., Region);
    ring(x, y, 140., Ink);
    let positions = [-90., -30., 30., 90.];
    for dx in positions {
        for dy in positions {
            ring(x + dx, y + dy, 10., Purple);
            marker((x + dx, y + dy), 4., Purple);
        }
    }
    begin();
    circle(x, y, 70.);
    stroke(Teal, 4., Line::Dash);
    line((x + 70., y), (525., y), Teal);
    label("R/2", 575., 170., Teal);
    line((x + 126., y + 61.), (524., 275.), Ink);
    label("R", 556., 276., Ink);
}

fn strips() {
    vector((108., 293.), (108., 34.), Purple);
    label("I", 66., 59., Purple);
    guide((108., 171.), (251., 171.));
    label("c", 178., 146., Ink);
    for (i, s) in ["A", "B", "C"].iter().enumerate() {
        let x = 251. + 117. * i as f64;
        if i % 2 == 0 {
            box_fill(x, 67., 117., 208., Region);
        }
        begin();
        rect(x, 67., 117., 208.);
        stroke(Teal, 3., Line::Solid);
        label(s, x + 58., 171., Ink);
    }
    label("b", 637., 171., Ink);
    guide((251., 287.), (602., 287.));
    label("a", 426., 310., Ink);
}

fn capacitor() {
    for (x, s) in [(240., "+"), (480., "−")] {
        segment((x, 36.), (x, 304.), Ink, 10., Line::Solid);
        for y in [70., 137., 204., 271.] {
            label(s, if x < 360. { x - 29. } else { x + 29. }, y, Purple);
        }
    }
    for y in [70., 137., 204., 271.] {
        vector((266., y), (454., y), Teal);
    }
    label("E", 360., 102., Teal);
    for x in [49., 480.] {
        line((x, 170.), (x + 191., 170.), Purple);
        arrow_head((x, 170.), (x + 115., 170.), Purple);
        label("I", x + 96., 135., Purple);
    }
}

fn moments() {
    for (i, dir) in [3, 6, 0, 5, 1, 4, 2, 7].iter().enumerate() {
        let angle = f64::from(*dir) * PI / 4.;
        let (x, y) = (135. + 150. * (i % 4) as f64, 81. + 178. * (i / 4) as f64);
        let (dx, dy) = (43. * angle.cos(), 43. * angle.sin());
        ring(x, y, 64., Grid);
        vector((x - dx, y - dy), (x + dx, y + dy), Teal);
    }
    label("磁気モーメント", 360., 170., Ink);
}

fn change(quantity: &str) {
    axes(quantity, "t");
    for x in [280., 452.] {
        guide((x, 77.), (x, 268.));
    }
    path(&[(108., 268.), (280., 77.), (452., 77.), (624., 268.)]);
    stroke(Teal, 7., Line::Solid);
    for (x, s) in [(194., "A"), (366., "B"), (538., "C")] {
        label(s, x, 307., Ink);
    }
}

fn rod() {
    for x in [195., 287., 379., 560., 652.] {
        for y in [124., 215.] {
            cross(x, y, 10., Teal);
        }
    }
    label("B", 305., 170., Teal);
    for y in [65., 275.] {
        line((100., y), (649., y), Ink);
    }
    path(&[
        (100., 65.),
        (100., 114.),
        (83., 128.),
        (117., 149.),
        (83., 170.),
        (117., 191.),
        (83., 212.),
        (100., 226.),
        (100., 275.),
    ]);
    stroke(Ink, 4., Line::Solid);
    label("R", 47., 170., Ink);
    segment((465., 45.), (465., 295.), Purple, 14., Line::Solid);
    label("ℓ", 433., 170., Purple);
    vector((484., 170.), (631., 170.), Amber);
    label("v", 598., 138., Amber);
}

fn energy() {
    path(&[(108., 268.), (548., 63.), (548., 268.)]);
    close();
    fill(Region);
    axes("Li", "i");
    guide((108., 63.), (548., 63.));
    guide((548., 63.), (548., 268.));
    segment((108., 268.), (548., 63.), Teal, 6., Line::Solid);
    label("LI", 67., 68., Ink);
    label("I", 548., 306., Ink);
    label("U", 408., 207., Teal);
}

fn coax() {
    for (r, out, color) in [(73., true, Purple), (138., false, Teal)] {
        ring(350., 170., r, color);
        for i in 0..8 {
            let t = TAU * (f64::from(i) + 0.5) / 8.;
            normal(350. + r * t.cos(), 170. + r * t.sin(), out, color);
        }
    }
    marker((350., 170.), 5., Ink);
    vector((350., 170.), (423., 170.), Ink);
    vector((350., 170.), (212., 170.), Ink);
    label("a", 380., 142., Ink);
    label("b", 250., 145., Ink);
    normal(555., 130., true, Purple);
    label("+I", 609., 130., Purple);
    normal(555., 210., false, Teal);
    label("−I", 609., 210., Teal);
}
