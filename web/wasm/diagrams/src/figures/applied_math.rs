use super::{Point, arc, box_fill, guide, label, line, marker, path, ring, segment, vector};
use crate::{Color::*, Line, begin, close, fill, line_to, move_to, stroke};
use std::f64::consts::FRAC_PI_2;

pub(super) fn draw(id: u32) -> bool {
    let diagram: fn() = match id {
        51 => cover,
        52 => contours,
        53 => tangent,
        54 => chain,
        55 => saddle,
        56 => constraint,
        57 => grid,
        58 => triangle,
        59 => sector,
        60 => mapping,
        61 => puncture,
        _ => return false,
    };
    if id != 51 {
        box_fill(0., 0., 720., 340., Background);
    }
    diagram();
    true
}

fn cover() {
    // Project z = u² − v² to the left of the mascot. Draw the nearer
    // tiles last, so the back of the mesh disappears behind the saddle.
    let at = |i: i32, j: i32| {
        let (u, v) = (f64::from(i) / 4., f64::from(j) / 4.);
        (
            175. + 97. * u - 58. * v,
            170. + 42. * u + 57. * v - 89. * (u * u - v * v),
        )
    };
    for i in -4..4 {
        for j in -4..4 {
            let p = at(i, j);
            let q = at(i + 1, j);
            let r = at(i, j + 1);
            path(&[p, q, at(i + 1, j + 1), r]);
            close();
            fill(Region);
            stroke(Accent, 3., Line::Solid);
            if i == 0 {
                segment(p, r, Purple, 6., Line::Solid);
            }
            if j == 0 {
                segment(p, q, Teal, 6., Line::Solid);
            }
        }
    }
}

fn quadrant((x, y): Point, right: f64, top: f64, horizontal: &str, vertical: &str) {
    vector((x, y), (right, y), Ink);
    vector((x, y), (x, top), Ink);
    label("O", x - 25., y + 25., Ink);
    label(horizontal, right + 25., y, Ink);
    label(vertical, x - 30., top + 6., Ink);
}

fn x_tick(x: f64, y: f64, value: &str) {
    line((x, y), (x, y + 7.), Ink);
    label(value, x, y + 30., Ink);
}

fn y_tick(x: f64, y: f64, value: &str) {
    line((x - 7., y), (x, y), Ink);
    label(value, x - 30., y, Ink);
}

fn contours() {
    let at = |x: f64, y: f64| (195. + 96. * x, 272. - 51. * y);
    quadrant(at(0., 0.), 640., 16., "x", "y");
    for (h, title) in [(2., "高さ 2"), (3., "高さ 3"), (4., "高さ 4")] {
        segment(at(0., h), at(h, 0.), Teal, 5., Line::Solid);
        label(title, 116., at(0., h).1, Teal);
    }
    for (x, value) in [(1., "1"), (3., "3")] {
        guide(at(x, 0.), at(x, 1.));
        x_tick(at(x, 0.).0, 272., value);
    }
    let p = at(1., 1.);
    guide(at(0., 1.), p);
    y_tick(195., p.1, "1");
    vector(p, at(3., 1.), Purple);
    marker(p, 7., Purple);
    label("P", p.0 - 24., p.1 + 25., Purple);
}

fn parabola(at: impl Fn(f64, f64) -> Point, from: f64, to: f64) {
    begin();
    let (x, y) = at(from, from * from);
    move_to(x, y);
    for i in 1..=80 {
        let t = from + (to - from) * f64::from(i) / 80.;
        let (x, y) = at(t, t * t);
        line_to(x, y);
    }
    stroke(Teal, 6., Line::Solid);
}

fn tangent() {
    let at = |x: f64, z: f64| (140. + 198. * x, 275. - 57. * z);
    quadrant(at(0., 0.), 636., 24., "x", "z");
    for (x, value) in [(1., "1"), (2., "2")] {
        guide(at(x, 0.), at(x, x * x));
        x_tick(at(x, 0.).0, 275., value);
    }
    parabola(at, 0., 2.);
    segment(at(0.2, -0.6), at(2.45, 3.9), Purple, 5., Line::Dash);
    marker(at(1., 1.), 8., Ink);
    label("P", 326., 179., Ink);
    label("z = x²", 402., 68., Teal);
    label("接線", 600., 136., Purple);
}

fn chain() {
    for (x, y, name) in [
        (90., 170., "t"),
        (360., 68., "x"),
        (360., 272., "y"),
        (630., 170., "z"),
    ] {
        marker((x, y), 38., Region);
        ring(x, y, 38., Ink);
        label(name, x, y, Ink);
    }
    for (dy, color, left, right) in [(-1., Teal, "2", "3"), (1., Purple, "−1", "4")] {
        let y = 170. + dy * 16.;
        let end = 170. + dy * 86.;
        vector((132., y), (318., end), color);
        vector((402., end), (588., y), color);
        label(left, 216., 170. + dy * 88., color);
        label(right, 504., 170. + dy * 88., color);
    }
}

fn saddle() {
    for (x, y, sign, axis, formula) in [
        (180., 232., 1., "x", "z = x²"),
        (530., 108., -1., "y", "z = −y²"),
    ] {
        vector((x - 150., y), (x + 143., y), Ink);
        vector((x, 264.), (x, 36.), Ink);
        label("z", x - 30., 40., Ink);
        label(axis, x + 165., y, Ink);
        label("O", x - 25., y + sign * 25., Ink);
        parabola(|t, z| (x + 120. * t, y - sign * 150. * z), -1., 1.);
        marker((x, y), 7., Purple);
        label(formula, x, 305., Teal);
    }
}

fn constraint() {
    let origin = (235., 278.);
    let p = (343., 170.);
    quadrant(origin, 517., 16., "x", "y");
    segment((235., 62.), (451., 278.), Teal, 6., Line::Solid);
    x_tick(451., 278., "4");
    y_tick(235., 62., "4");
    label("x + y = 4", 458., 116., Teal);
    line(origin, p, Purple);
    path(&[(326., 187.), (343., 204.), (360., 187.)]);
    stroke(Purple, 3., Line::Solid);
    marker(p, 7., Purple);
    label("P", 359., 140., Purple);
}

fn grid() {
    box_fill(185., 70., 312., 208., Region);
    for (x, tick, lower, upper) in [
        (289., "1", "1", "2"),
        (393., "2", "2", "3"),
        (497., "3", "3", "4"),
    ] {
        line((x, 70.), (x, 278.), Teal);
        x_tick(x, 278., tick);
        label(upper, x - 52., 122., Ink);
        label(lower, x - 52., 226., Ink);
    }
    for (y, tick) in [(174., "1"), (70., "2")] {
        line((185., y), (497., y), Teal);
        y_tick(185., y, tick);
    }
    quadrant((185., 278.), 559., 16., "x", "y");
}

fn triangle() {
    let origin = (243., 278.);
    let top = (461., 60.);
    guide((243., 60.), top);
    path(&[origin, top, (461., 278.)]);
    fill(Region);
    stroke(Teal, 5., Line::Solid);
    quadrant(origin, 528., 16., "x", "y");
    x_tick(461., 278., "2");
    y_tick(243., 60., "2");
    label("y = x", 311., 140., Teal);
    vector((326., 195.), (461., 195.), Purple);
}

fn sector() {
    let origin = (250., 278.);
    for (r, color, value) in [(216., Region, "3"), (72., Background, "1")] {
        arc(origin, (r, r), -FRAC_PI_2, 0.);
        line_to(origin.0, origin.1);
        close();
        fill(color);
        stroke(Teal, 5., Line::Solid);
        x_tick(origin.0 + r, origin.1, value);
        y_tick(origin.0, origin.1 - r, value);
    }
    quadrant(origin, 528., 16., "x", "y");
}

fn mapping() {
    // Use the same scale in both planes. The images of the unit vectors
    // (2, 0) and (1, 1) span the parallelogram.
    let u = 88.;
    let y = 242.;
    let top = y - u;
    let a = 91.;
    box_fill(a, top, u, u, Region);
    path(&[(a, top), (a + u, top), (a + u, y)]);
    stroke(Teal, 5., Line::Solid);
    quadrant((a, y), 225., 87., "u", "v");
    x_tick(a + u, y, "1");
    y_tick(a, top, "1");
    vector((246., 180.), (327., 180.), Purple);

    let b = 368.;
    let p = b + u;
    let q = b + 2. * u;
    let r = b + 3. * u;
    path(&[(b, y), (p, top), (r, top), (q, y)]);
    fill(Region);
    stroke(Teal, 5., Line::Solid);
    guide((b, top), (p, top));
    guide((p, top), (p, y));
    guide((r, top), (r, y));
    quadrant((b, y), 674., 87., "x", "y");
    y_tick(b, top, "1");
    for (x, value) in [(p, "1"), (q, "2"), (r, "3")] {
        x_tick(x, y, value);
    }
}

fn puncture() {
    let center = (350., 170.);
    marker(center, 126., Region);
    marker(center, 45., Background);
    ring(center.0, center.1, 126., Teal);
    ring(center.0, center.1, 45., Purple);
    vector((144., 170.), (556., 170.), Ink);
    vector((350., 322.), (350., 18.), Ink);
    label("x", 580., 170., Ink);
    label("y", 321., 23., Ink);
    label("O", 330., 190., Ink);
    label("ε", 408., 196., Purple);
    label("1", 493., 196., Teal);
}
