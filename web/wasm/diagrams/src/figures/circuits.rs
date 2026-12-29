use super::{
    CURVES, Plot, arc, box_fill, guide, label, line, marker, path, ring, segment, underdamped_step,
    vector,
};
use crate::{Align, Color::*, Line, begin, circle, stroke, text};
use std::f64::consts::{PI, TAU};

pub(super) fn draw(id: u32) -> bool {
    let diagram: fn() = match id {
        31 => cover,
        32 => rl,
        33 => charge,
        34 => damping,
        35 => delay,
        36 => rc,
        37 => half,
        38 => square,
        39 => spectrum,
        40 => pulse,
        41 => sinc,
        42 => impulse,
        43 => lowpass,
        _ => return false,
    };
    if id != 31 {
        box_fill(0., 0., 720., 340., Background);
    }
    diagram();
    true
}

fn resistor(x: f64, y: f64, width: f64) {
    path(&[
        (x, y),
        (x + 10., y - 16.),
        (x + 30., y + 16.),
        (x + 50., y - 16.),
        (x + 70., y + 16.),
        (x + 90., y - 16.),
        (x + 110., y + 16.),
        (x + 120., y),
    ]);
    stroke(Purple, width, Line::Solid);
}

fn capacitor(x: f64, y: f64, width: f64) {
    for plate in [y - 12., y + 12.] {
        segment((x - 40., plate), (x + 40., plate), Teal, width, Line::Solid);
    }
}

fn cover() {
    // Leave the right side transparent for the course mascot.
    for (top, edge, pole) in [(68., 128., 158.), (272., 212., 182.)] {
        path(&[(60., edge), (60., top), (114., top)]);
        stroke(Accent, 7., Line::Solid);
        path(&[(234., top), (286., top), (286., pole)]);
        stroke(Accent, 7., Line::Solid);
    }
    begin();
    circle(60., 170., 42.);
    stroke(Teal, 7., Line::Solid);
    let wave = Plot {
        left: 33.,
        top: 153.,
        width: 54.,
        height: 34.,
        ..Plot::new((0., TAU), (-1., 1.))
    };
    wave.curve(f64::sin, CURVES[0]);
    for x in [129., 159., 189., 219.] {
        arc((x, 68.), (15., 22.), PI, TAU);
        stroke(Purple, 7., Line::Solid);
    }
    capacitor(286., 170., 8.);
    resistor(114., 272., 7.);
}

fn source(x: f64, y: f64) {
    ring(x, y, 40., Teal);
    label("+", x, y - 15., Teal);
    label("−", x, y + 15., Teal);
}

fn rl() {
    path(&[(120., 142.), (120., 92.), (180., 92.), (255., 48.)]);
    stroke(Ink, 4., Line::Solid);
    line((263., 92.), (330., 92.), Ink);
    marker((180., 92.), 7., Ink);
    marker((263., 92.), 7., Ink);
    resistor(330., 92., 5.);
    label("R = 4 Ω", 390., 40., Purple);
    path(&[(450., 92.), (508., 92.), (508., 122.)]);
    stroke(Ink, 4., Line::Solid);
    for y in [137., 167., 197., 227.] {
        arc((508., y), (24., 15.), -PI / 2., PI / 2.);
        stroke(Amber, 5., Line::Solid);
    }
    label("L = 2 H", 615., 182., Amber);
    path(&[(508., 242.), (508., 272.), (120., 272.), (120., 222.)]);
    stroke(Ink, 4., Line::Solid);
    vector((360., 272.), (280., 272.), Ink);
    label("i", 320., 241., Ink);
    source(120., 182.);
    label("E = 12 V", 256., 182., Teal);
}

fn rc() {
    source(140., 170.);
    label("vᵢ", 58., 170., Teal);
    path(&[(140., 130.), (140., 74.), (260., 74.)]);
    stroke(Ink, 4., Line::Solid);
    resistor(260., 74., 5.);
    label("R", 320., 28., Purple);
    line((380., 74.), (600., 74.), Ink);
    path(&[(140., 210.), (140., 266.), (600., 266.)]);
    stroke(Ink, 4., Line::Solid);
    for (y, plate) in [(74., 158.), (266., 182.)] {
        marker((480., y), 7., Ink);
        line((480., y), (480., plate), Ink);
        ring(608., y, 8., Ink);
    }
    capacitor(480., 170., 6.);
    label("C", 407., 170., Teal);
    label("+", 608., 117., Ink);
    label("vₒ", 608., 170., Ink);
    label("−", 608., 223., Ink);
}

fn axes(vertical: &str, horizontal: &str) {
    vector((112., 266.), (112., 15.), Ink);
    vector((112., 266.), (682., 266.), Ink);
    text(vertical, 136., 30., 30., Ink, Align::Left);
    text(horizontal, 692., 305., 30., Ink, Align::Right);
    label("0", 86., 298., Ink);
}

fn capacitor_axes(units: &str, horizontal: &str) {
    axes("v", horizontal);
    text("C", 152., 39., 21., Ink, Align::Left);
    text(units, 172., 30., 30., Ink, Align::Left);
}

fn response_plot(max_x: f64, max_y: f64) -> Plot {
    Plot {
        left: 112.,
        top: 78.,
        width: 518.,
        height: 188.,
        ..Plot::new((0., max_x), (0., max_y))
    }
}

fn reading(plot: Plot, x: f64, y: f64, x_tick: &str, y_tick: &str) {
    let point = plot.at((x, y));
    guide((plot.left, point.1), point);
    guide(point, (point.0, plot.bottom()));
    label(x_tick, point.0, 303., Ink);
    text(y_tick, 91., point.1, 30., Ink, Align::Right);
    marker(point, 8., Purple);
}

fn charge() {
    capacitor_axes("(V)", "t (ms)");
    let plot = response_plot(9., 10.);
    let voltage = |t: f64| 10. * (1. - (-t / 2.).exp());
    plot.horizontal(10., Ink, Line::Dot);
    label("10", 70., plot.top, Ink);
    plot.curve(voltage, CURVES[0]);
    reading(plot, 2., voltage(2.), "2", "6.3");
}

fn damping() {
    capacitor_axes("/ E", "t");
    let plot = Plot {
        top: 30.,
        height: 236.,
        ..response_plot(12., 1.6)
    };
    plot.horizontal(1., Ink, Line::Dot);
    label("1", 74., plot.at((0., 1.)).1, Ink);
    // Unit natural frequency, with damping ratios 1/4, 1 and 2.
    plot.curve(|t| underdamped_step(t, 0.25, 15_f64.sqrt() / 4.), CURVES[0]);
    plot.curve(|t| 1. - (1. + t) * (-t).exp(), CURVES[1]);
    let slow = -2. + 3_f64.sqrt();
    let fast = -2. - 3_f64.sqrt();
    plot.curve(
        |t| 1. + (fast * (slow * t).exp() - slow * (fast * t).exp()) / (slow - fast),
        CURVES[2],
    );
    for (i, (color, style)) in CURVES.into_iter().enumerate() {
        let x = 314. + i as f64 * 119.;
        segment((x, 226.), (x + 54., 226.), color, 4., style);
        label(["A", "B", "C"][i], x + 80., 226., color);
    }
}

fn delay() {
    axes("v (V)", "t (s)");
    guide((112., 88.), (324., 88.));
    label("3", 76., 88., Ink);
    label("2", 324., 303., Ink);
    path(&[(112., 266.), (324., 266.), (324., 88.), (630., 88.)]);
    stroke(Teal, 6., Line::Solid);
}

fn half() {
    axes("v", "θ");
    let plot = response_plot(4. * PI, 1.);
    guide((112., plot.top), plot.at((PI / 2., 1.)));
    label("E", 76., plot.top, Ink);
    plot.curve(|theta| theta.sin().max(0.), CURVES[0]);
    for n in [1., 3.] {
        segment(
            plot.at((n * PI, 0.)),
            plot.at(((n + 1.) * PI, 0.)),
            Teal,
            6.,
            Line::Solid,
        );
    }
    for (n, tick) in [(1., "π"), (2., "2π"), (3., "3π"), (4., "4π")] {
        let (x, y) = plot.at((n * PI, 0.));
        marker((x, y), 6., Teal);
        label(tick, x, 303., Ink);
    }
}

fn centered_axes(zero: f64, vertical: &str) {
    vector((34., zero), (691., zero), Ink);
    vector((360., 266.), (360., 15.), Ink);
    text(vertical, 384., 30., 30., Ink, Align::Left);
    label("0", 360., 303., Ink);
}

fn square() {
    centered_axes(162., "v");
    label("θ", 682., 199., Ink);
    label("E", 326., 82., Ink);
    label("−E", 406., 242., Ink);
    for (x, tick) in [(88., "−2π"), (224., "−π"), (496., "π"), (632., "2π")] {
        guide((x, 82.), (x, 242.));
        label(tick, x, 303., Ink);
    }
    for x in [88., 360.] {
        segment((x, 82.), (x + 136., 82.), Teal, 6., Line::Solid);
        segment((x + 136., 242.), (x + 272., 242.), Teal, 6., Line::Solid);
    }
    segment((42., 242.), (88., 242.), Teal, 6., Line::Solid);
    segment((632., 82.), (678., 82.), Teal, 6., Line::Solid);
}

fn spectrum() {
    axes("実効値 (V)", "f (Hz)");
    for (x, y, f, rms) in [
        (562., 235., "250", "1"),
        (382., 204., "150", "2"),
        (202., 80., "50", "6"),
    ] {
        segment((114., y), (x, y), Grid, 2., Line::Solid);
        segment((x, 266.), (x, y), Teal, 7., Line::Solid);
        marker((x, y), 8., Teal);
        label(f, x, 303., Ink);
        label(rms, x + 32., y, Teal);
    }
}

fn pulse() {
    box_fill(216., 88., 288., 178., Region);
    centered_axes(266., "v (V)");
    text("t (s)", 692., 303., 30., Ink, Align::Right);
    label("2", 182., 88., Ink);
    label("−1", 216., 303., Ink);
    label("1", 504., 303., Ink);
    path(&[
        (44., 266.),
        (216., 266.),
        (216., 88.),
        (504., 88.),
        (504., 266.),
        (656., 266.),
    ]);
    stroke(Teal, 6., Line::Solid);
}

fn sinc() {
    centered_axes(222., "F(ω)");
    text("ω (rad/s)", 692., 155., 30., Ink, Align::Right);
    let plot = Plot {
        left: 45.,
        top: 78.,
        width: 630.,
        height: 180.,
        ..Plot::new((-3.5 * PI, 3.5 * PI), (-1., 4.))
    };
    plot.curve(|w| if w == 0. { 4. } else { 4. * w.sin() / w }, CURVES[0]);
    label("4", 312., 78., Ink);
    marker((360., 78.), 7., Teal);
    for (n, tick) in [
        (-3., "−3π"),
        (-2., "−2π"),
        (-1., "−π"),
        (1., "π"),
        (2., "2π"),
        (3., "3π"),
    ] {
        let (x, y) = plot.at((n * PI, 0.));
        marker((x, y), 6., Teal);
        label(tick, x, 303., Ink);
    }
}

fn impulse() {
    axes("x", "t");
    for (x, y, name, width, height, color, style) in [
        (512., 178., "A", "ε", "1/ε", Teal, Line::Solid),
        (312., 90., "B", "ε/2", "2/ε", Purple, Line::Dash),
    ] {
        path(&[(112., 266.), (112., y), (x, y), (x, 266.)]);
        stroke(color, 5., style);
        label(name, x + 32., y, color);
        label(width, x, 303., color);
        text(height, 91., y, 30., color, Align::Right);
    }
}

fn lowpass() {
    axes("振幅比", "f (Hz)");
    let plot = Plot {
        width: 452.,
        ..response_plot(400., 1.)
    };
    let gain = |f: f64| 1. / (1. + (f / 100.).powi(2)).sqrt();
    label("1", 76., plot.top, Ink);
    label("400", plot.right(), 303., Ink);
    plot.curve(gain, CURVES[0]);
    reading(plot, 100., gain(100.), "100", "0.71");
}
