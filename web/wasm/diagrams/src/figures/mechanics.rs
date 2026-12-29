use super::{Point, arc, box_fill, guide, label, line, marker, path, ring, segment, vector};
use crate::{Color::*, Line, begin, circle, close, fill, line_to, stroke};
use std::f64::consts::{FRAC_PI_2, PI, TAU};

pub(super) fn draw(id: u32) -> bool {
    let diagram: fn() = match id {
        71 => cover,
        72 => potential,
        73 => valley,
        74 => slope,
        75 => moment,
        76 => orbit,
        77 => balance,
        78 => collision,
        79 => pair,
        80 => lever,
        81 => inertia,
        82 => rolling,
        83 => wheel,
        84 => pendulum,
        _ => return false,
    };
    if id != 71 {
        box_fill(0., 0., 720., 340., Background);
    }
    diagram();
    true
}

// Draw the swing to the left of the mascot. The dashed positions all share
// the same pivot and string length as the solid bob.
fn cover() {
    let pivot = (178., 47.);
    let length = 230.;
    let angle = 0.58_f64;
    let bob = |t: f64| (pivot.0 + length * t.sin(), pivot.1 + length * t.cos());
    segment((97., 35.), (259., 35.), Purple, 10., Line::Solid);
    arc(
        pivot,
        (length, length),
        FRAC_PI_2 - angle,
        FRAC_PI_2 + angle,
    );
    stroke(Accent, 5., Line::Dash);
    for t in [0., angle] {
        let p = bob(t);
        segment(pivot, p, Accent, 4., Line::Dash);
        marker(p, 29., Region);
        ring(p.0, p.1, 29., Teal);
    }
    let p = bob(-angle);
    segment(pivot, p, Teal, 7., Line::Solid);
    marker(p, 32., Teal);
    marker((p.0 - 10., p.1 - 11.), 8., Background);
    marker(pivot, 16., Purple);
    marker(pivot, 6., Background);
}

// A length has two end marks, distinct from the arrows for vectors.
fn dimension(a: Point, b: Point) {
    let (x, y) = (b.0 - a.0, b.1 - a.1);
    let scale = 10. / x.hypot(y);
    let (dx, dy) = (-y * scale, x * scale);
    segment(a, b, Ink, 2., Line::Solid);
    for (x, y) in [a, b] {
        segment((x - dx, y - dy), (x + dx, y + dy), Ink, 3., Line::Solid);
    }
}

// Points at t = ±1 have the same height. The valley has a wider right
// side while the potential graph is a single quadratic function of x.
fn parabola(at: impl Fn(f64) -> Point) {
    path(&[at(-1.15)]);
    for i in -114..=115 {
        let (x, y) = at(f64::from(i) / 100.);
        line_to(x, y);
    }
    stroke(Teal, 6., Line::Solid);
    for (t, name) in [(-1., "A"), (0., "B"), (1., "C")] {
        let p = at(t);
        marker(p, 10., Purple);
        if t == 0. {
            label(name, p.0, p.1 + 36., Purple);
        } else {
            label(name, p.0 - t * 36., p.1 - 28., Purple);
        }
    }
}

fn potential() {
    vector((83., 284.), (83., 24.), Ink);
    vector((83., 284.), (647., 284.), Ink);
    label("U", 47., 39., Ink);
    label("x", 675., 284., Ink);
    parabola(|t| (370. + 222. * t, 211. - 134. * t * t));
}

fn valley() {
    let at = |t: f64| {
        let width = if t < 0. { 176. } else { 306. };
        (275. + width * t, 251. - 157. * t * t)
    };
    guide(at(-1.), (649., 94.));
    guide(at(0.), (649., 251.));
    dimension((649., 94.), (649., 251.));
    label("h", 680., 172., Ink);
    parabola(at);
}

fn slope() {
    // Local coordinates along and perpendicular to the plane.
    let theta = 0.35_f64;
    let (s, c) = theta.sin_cos();
    let at = |u: f64, h: f64| (104. + u * c + h * s, 121. + u * s - h * c);
    let end = at(500., 0.);
    line((80., end.1), (628., end.1), Ink);
    for i in 0..15 {
        let u = 15. + f64::from(i) * 20.;
        segment(at(u, 0.), at(u - 12., -14.), Ink, 2., Line::Solid);
    }
    line(at(0., 0.), end, Ink);
    arc(end, (112., 112.), PI, PI + theta);
    stroke(Purple, 3., Line::Solid);
    label("θ", end.0 - 168., end.1 - 29., Purple);
    path(&[at(74., 0.), at(186., 0.), at(186., 68.), at(74., 68.)]);
    close();
    fill(Region);
    stroke(Teal, 5., Line::Solid);
    vector(at(205., 34.), at(341., 34.), Purple);
    let v = at(273., 64.);
    label("v", v.0, v.1, Purple);
    for u in [0., 500.] {
        guide(at(u, 0.), at(u, 99.));
    }
    dimension(at(0., 99.), at(500., 99.));
    let length = at(250., 133.);
    label("ℓ", length.0, length.1, Ink);
}

fn moment() {
    let o = (157., 250.);
    let p = (544., 250.);
    path(&[(509., 250.), (509., 215.), (544., 215.)]);
    stroke(Ink, 3., Line::Solid);
    vector(o, p, Teal);
    vector(p, (544., 40.), Purple);
    marker(o, 9., Ink);
    marker(p, 8., Ink);
    label("O", 157., 291., Ink);
    label("P", 544., 291., Ink);
    label("r", 350., 216., Teal);
    label("F", 582., 124., Purple);
}

fn orbit() {
    let a = 150.;
    let c = a / 3.;
    let b = f64::sqrt(a * a - c * c);
    let o = (360. - c, 170.);
    arc((360., 170.), (a, b), 0., TAU);
    stroke(Teal, 5., Line::Solid);
    for (dx, name, distance) in [(-a, "A", "r"), (a, "B", "2r")] {
        let p = (360. + dx, 170.);
        line(o, p, Ink);
        marker(p, 10., Purple);
        label(name, p.0 + dx.signum() * 39., 170., Purple);
        label(distance, (o.0 + p.0) / 2., 138., Ink);
    }
    marker(o, 10., Amber);
    label("O", o.0, 210., Ink);
}

fn balance() {
    vector((57., 175.), (673., 175.), Ink);
    for (i, value) in ["0", "1", "2", "3", "4"].into_iter().enumerate() {
        let x = 110. + 110. * i as f64;
        line((x, 164.), (x, 186.), Ink);
        label(value, x, 225., Ink);
    }
    label("x (m)", 650., 225., Ink);
    for (x, radius, mass, color) in [(110., 17., "1 kg", Teal), (550., 29., "3 kg", Purple)] {
        marker((x, 175.), radius, color);
        label(mass, x, 104., color);
    }
}

fn collision() {
    line((51., 269.), (669., 269.), Ink);
    for (x, direction, mass, color) in [(163., 1., "2 kg", Teal), (557., -1., "1 kg", Purple)] {
        for cx in [x - 53., x + 53.] {
            ring(cx, 248., 20., Ink);
            marker((cx, 248.), 6., Ink);
        }
        path(&[
            (x - 90., 148.),
            (x + 90., 148.),
            (x + 90., 228.),
            (x - 90., 228.),
        ]);
        close();
        fill(Background);
        stroke(color, 5., Line::Solid);
        label(mass, x, 188., color);
        vector((x, 101.), (x + 160. * direction, 101.), color);
        label("3 m/s", x + 80. * direction, 62., color);
    }
}

fn pair() {
    let o = (360., 170.);
    for direction in [-1., 1.] {
        let x = 360. + direction * 184.;
        let p = (x, 170.);
        line(o, p, Ink);
        label("r", (x + o.0) / 2., 138., Ink);
        vector(p, (x, 170. - 130. * direction), Purple);
        label("p", x + 42. * direction, 170. - 79. * direction, Purple);
        marker(p, 18., Teal);
        label("m", x, 170. + 48. * direction, Teal);
    }
    marker(o, 9., Ink);
    label("O", 360., 210., Ink);
}

fn lever() {
    let pivot = (308., 124.);
    for x in [108., 308., 608.] {
        guide((x, 68.), (x, 124.));
    }
    dimension((108., 68.), (308., 68.));
    dimension((308., 68.), (608., 68.));
    label("2 m", 208., 34., Ink);
    label("3 m", 458., 34., Ink);
    path(&[pivot, (263., 192.), (353., 192.)]);
    close();
    fill(Region);
    stroke(Teal, 4., Line::Solid);
    segment((108., 124.), (608., 124.), Teal, 11., Line::Solid);
    marker(pivot, 10., Ink);
    label("O", 308., 232., Ink);
    for (x, force, dx) in [(108., "30 N", 67.), (608., "F", -44.)] {
        vector((x, 124.), (x, 295.), Purple);
        label(force, x + dx, 224., Purple);
    }
}

fn inertia() {
    guide((329., 47.), (329., 293.));
    for (x, radius, name, distance) in [(164., 65., "A", "r"), (521., 130., "B", "2r")] {
        label(name, x, 51., Ink);
        for dx in [-radius, radius] {
            let p = (x + dx, 178.);
            line((x, 178.), p, Ink);
            marker(p, 18., Teal);
            label("m", p.0, 225., Teal);
            label(distance, x + dx / 2., 138., Ink);
        }
        marker((x, 178.), 12., Background);
        ring(x, 178., 12., Purple);
        marker((x, 178.), 4., Purple);
        label("O", x, 225., Purple);
    }
}

fn rolling() {
    let g = (293., 165.);
    line((72., 276.), (648., 276.), Ink);
    marker(g, 110., Region);
    ring(g.0, g.1, 110., Teal);
    guide((293., 55.), (293., 275.));
    vector(g, (563., 165.), Purple);
    label("v", 491., 128., Purple);
    for y in [55., 165., 275.] {
        marker((293., y), 8., Ink);
    }
    label("A", 293., 22., Ink);
    label("G", 255., 165., Ink);
    label("B", 293., 310., Ink);
    // Angles increase clockwise in canvas coordinates.
    arc(g, (143., 143.), -1.24, -0.36);
    stroke(Purple, 4., Line::Solid);
    let at = |t: f64| (g.0 + 143. * t.cos(), g.1 + 143. * t.sin());
    vector(at(-0.36), at(-0.18), Purple);
}

fn wheel() {
    let theta = 0.32_f64;
    let (s, c) = theta.sin_cos();
    let radius = 49.;
    let base = |u: f64| (74. + u * c, 114. + u * s);
    let center = |u: f64| (base(u).0 + radius * s, base(u).1 - radius * c);
    let top = center(45.);
    let bottom = center(507.);
    line(base(0.), base(568.), Ink);
    marker(top, radius, Region);
    ring(top.0, top.1, radius, Teal);
    begin();
    circle(bottom.0, bottom.1, radius);
    stroke(Teal, 3., Line::Dash);
    for p in [top, bottom] {
        guide(p, (637., p.1));
        marker(p, 8., Purple);
    }
    dimension((637., top.1), (637., bottom.1));
    label("h", 672., (top.1 + bottom.1) / 2., Ink);
}

fn pendulum() {
    let o = (224., 47.);
    let theta = 0.92_f64;
    let (s, c) = theta.sin_cos();
    let at = |u: f64, h: f64| (o.0 + u * s + h * c, o.1 + u * c - h * s);
    let g = at(164., 0.);
    guide(o, (o.0, 303.));
    arc(o, (94., 94.), FRAC_PI_2 - theta, FRAC_PI_2);
    stroke(Ink, 3., Line::Solid);
    label("θ", 284., 169., Ink);
    for u in [0., 328.] {
        guide(at(u, 0.), at(u, 46.));
    }
    dimension(at(0., 46.), at(328., 46.));
    let length = at(164., 79.);
    label("ℓ", length.0, length.1, Ink);
    segment(o, at(328., 0.), Teal, 14., Line::Solid);
    marker(o, 12., Ink);
    label("O", 182., 47., Ink);
    vector(g, (g.0, 301.), Purple);
    marker(g, 9., Ink);
    label("G", g.0 - 33., g.1 + 18., Ink);
    label("Mg", g.0 + 54., 264., Purple);
}
