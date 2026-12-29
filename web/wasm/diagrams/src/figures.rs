mod applied_math;
mod circuits;
mod electromagnetics;
mod mechanics;

use std::f64::consts::{PI, TAU};

use crate::{Align, Color, Line, begin, circle, close, fill, line_to, move_to, rect, stroke, text};

type Point = (f64, f64);
type Tick<'a> = (f64, &'a str);

const CURVES: [(Color, Line); 3] = [
    (Color::Teal, Line::Solid),
    (Color::Purple, Line::Dash),
    (Color::Amber, Line::DashDot),
];
const FREQUENCY: &str = "ω [rad/s]";
const GAIN: &str = "Gain [dB]";
const LOG_TICKS: [Tick<'static>; 5] = [
    (0.01, "0.01"),
    (0.1, "0.1"),
    (1., "1"),
    (10., "10"),
    (100., "100"),
];

pub fn draw(id: u32) -> bool {
    let figure = match id {
        0 => waveform,
        1 => first_order_step,
        2 => second_order_step,
        3 => sine_response,
        4 => feedback,
        5 => first_order_bode,
        6 => resonance_bode,
        7 => combined_bode,
        8 => nyquist,
        9 => gain_margin,
        10 => levitation_region,
        11..=30 => return electromagnetics::draw(id),
        31..=50 => return circuits::draw(id),
        51..=70 => return applied_math::draw(id),
        71..=90 => return mechanics::draw(id),
        _ => return false,
    };
    if id != 0 {
        box_fill(0., 0., 720., 340., Color::Background);
    }
    figure();
    true
}

fn label(s: &str, x: f64, y: f64, color: Color) {
    text(s, x, y, 30., color, Align::Center);
}

fn line(a: Point, b: Point, color: Color) {
    segment(a, b, color, 4., Line::Solid);
}

fn guide(a: Point, b: Point) {
    segment(a, b, Color::Ink, 2., Line::Dash);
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

fn arc(center: Point, radii: Point, from: f64, to: f64) {
    let at = |t: f64| (center.0 + radii.0 * t.cos(), center.1 + radii.1 * t.sin());
    begin();
    let (x, y) = at(from);
    move_to(x, y);
    for i in 1..=96 {
        let (x, y) = at(from + (to - from) * f64::from(i) / 96.);
        line_to(x, y);
    }
}

#[derive(Clone, Copy)]
struct Plot {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
    x: Point,
    y: Point,
    logarithmic: bool,
}

impl Plot {
    fn new(x: Point, y: Point) -> Self {
        Self {
            left: 70.,
            top: 44.,
            width: 622.,
            height: 235.,
            x,
            y,
            logarithmic: false,
        }
    }

    fn log(x: Point, y: Point) -> Self {
        Self {
            logarithmic: true,
            ..Self::new(x, y)
        }
    }

    fn right(self) -> f64 {
        self.left + self.width
    }

    fn bottom(self) -> f64 {
        self.top + self.height
    }

    fn at(self, (x, y): Point) -> Point {
        let (min, max) = self.x;
        let x_fraction = if self.logarithmic {
            (x / min).log10() / (max / min).log10()
        } else {
            (x - min) / (max - min)
        };
        (
            self.left + self.width * x_fraction,
            self.bottom() - self.height * (y - self.y.0) / (self.y.1 - self.y.0),
        )
    }

    fn grid(self, x_label: &str, y_label: &str, x_ticks: &[Tick], y_ticks: &[Tick]) {
        for &(x, label) in x_ticks {
            let (left, _) = self.at((x, 0.));
            segment(
                (left, self.top),
                (left, self.bottom()),
                Color::Grid,
                1.,
                Line::Solid,
            );
            text(
                label,
                left,
                self.bottom() + 18.,
                17.,
                Color::Ink,
                Align::Center,
            );
        }
        for &(y, label) in y_ticks {
            let (_, top) = self.at((self.x.0, y));
            segment(
                (self.left, top),
                (self.right(), top),
                Color::Grid,
                1.,
                Line::Solid,
            );
            text(label, self.left - 8., top, 17., Color::Ink, Align::Right);
        }
        path(&[
            (self.left, self.top),
            (self.left, self.bottom()),
            (self.right(), self.bottom()),
        ]);
        stroke(Color::Ink, 1.4, Line::Solid);

        text(
            y_label,
            self.left,
            self.top - 19.,
            20.,
            Color::Ink,
            Align::Left,
        );
        text(
            x_label,
            self.left + self.width / 2.,
            self.bottom() + 44.,
            20.,
            Color::Ink,
            Align::Center,
        );
    }

    fn curve(self, evaluate: impl Fn(f64) -> f64, (color, style): (Color, Line)) {
        let (min, max) = self.x;
        self.parametric(
            |ratio| {
                let x = if self.logarithmic {
                    min * (max / min).powf(ratio)
                } else {
                    min + (max - min) * ratio
                };
                (x, evaluate(x))
            },
            (color, style),
        );
    }

    fn parametric(self, evaluate: impl Fn(f64) -> Point, (color, style): (Color, Line)) {
        begin();
        let (x, y) = self.at(evaluate(0.));
        move_to(x, y);
        for step in 1..=240 {
            let (x, y) = self.at(evaluate(f64::from(step) / 240.));
            line_to(x, y);
        }
        stroke(color, 3.5, style);
    }

    fn horizontal(self, y: f64, color: Color, style: Line) {
        segment(
            self.at((self.x.0, y)),
            self.at((self.x.1, y)),
            color,
            1.5,
            style,
        );
    }

    fn vertical(self, x: f64, color: Color, style: Line) {
        segment(
            self.at((x, self.y.0)),
            self.at((x, self.y.1)),
            color,
            1.5,
            style,
        );
    }
}

fn path(points: &[Point]) {
    begin();
    if let Some((&(x, y), rest)) = points.split_first() {
        move_to(x, y);
        for &(x, y) in rest {
            line_to(x, y);
        }
    }
}

fn segment(start: Point, end: Point, color: Color, width: f64, style: Line) {
    path(&[start, end]);
    stroke(color, width, style);
}

fn box_fill(x: f64, y: f64, width: f64, height: f64, color: Color) {
    begin();
    rect(x, y, width, height);
    fill(color);
}

fn marker((x, y): Point, radius: f64, color: Color) {
    begin();
    circle(x, y, radius);
    fill(color);
}

fn arrow_head(start: Point, end: Point, color: Color) {
    let dx = end.0 - start.0;
    let dy = end.1 - start.1;
    let length = dx.hypot(dy);
    let (ux, uy) = (dx / length, dy / length);
    let (x, y) = (end.0 - 12. * ux, end.1 - 12. * uy);
    path(&[end, (x - 6. * uy, y + 6. * ux), (x + 6. * uy, y - 6. * ux)]);
    close();
    fill(color);
}

fn arrow(start: Point, end: Point, color: Color) {
    segment(start, end, color, 2.7, Line::Solid);
    arrow_head(start, end, color);
}

fn legend(
    (left, top): Point,
    item_width: f64,
    columns: usize,
    labels: &[&str],
    styles: &[(Color, Line)],
) {
    let rows = labels.len().div_ceil(columns);
    let width = columns as f64 * item_width + 12.;
    let height = rows as f64 * 27. + 10.;
    box_fill(left, top, width, height, Color::Background);
    begin();
    rect(left, top, width, height);
    stroke(Color::Grid, 1.5, Line::Solid);
    for (index, (&label, &(color, style))) in labels.iter().zip(styles).enumerate() {
        let x = left + (index % columns) as f64 * item_width + 9.;
        let y = top + (index / columns) as f64 * 27. + 18.;
        segment((x, y), (x + 28., y), color, 3.5, style);
        text(label, x + 36., y, 18., Color::Ink, Align::Left);
    }
}

fn first_order_step() {
    let plot = Plot::new((0., 16.), (0., 1.11));
    plot.grid(
        "t [s]",
        "y(t)",
        &[
            (0., "0"),
            (1., "1"),
            (4., "4"),
            (8., "8"),
            (12., "12"),
            (16., "16"),
        ],
        &[
            (0., "0"),
            (0.25, "0.25"),
            (0.5, "0.5"),
            (0.75, "0.75"),
            (1., "1"),
        ],
    );
    plot.vertical(1., Color::Ink, Line::Dot);
    plot.horizontal(1., Color::Ink, Line::Dot);
    for (constant, style) in [1., 3., 5.].into_iter().zip(CURVES) {
        plot.curve(|time| 1. - (-time / constant).exp(), style);
    }
    marker(plot.at((1., 1. - (-1_f64).exp())), 5., Color::Teal);
    legend((486., 230.), 62., 3, &["A", "B", "C"], &CURVES);
}

fn second_order_step() {
    let plot = Plot::new((0., 12.), (0., 1.4));
    plot.grid(
        "t [s]",
        "y(t)",
        &[
            (0., "0"),
            (2., "2"),
            (4., "4"),
            (6., "6"),
            (8., "8"),
            (10., "10"),
            (12., "12"),
        ],
        &[
            (0., "0"),
            (0.25, "0.25"),
            (0.5, "0.5"),
            (0.75, "0.75"),
            (1., "1"),
            (1.25, "1.25"),
        ],
    );
    plot.horizontal(1., Color::Ink, Line::Dot);
    plot.curve(
        |time| underdamped_step(time, 0.35, (1_f64 - 0.35 * 0.35).sqrt()),
        CURVES[0],
    );
    plot.curve(|time| 1. - (1. + time) * (-time).exp(), CURVES[1]);
    plot.curve(
        |time| {
            let damping = 1.45;
            let frequency = (damping * damping - 1_f64).sqrt();
            let slow = -damping + frequency;
            let fast = -damping - frequency;
            1. + (fast * (slow * time).exp() - slow * (fast * time).exp()) / (slow - fast)
        },
        CURVES[2],
    );
    legend((486., 230.), 62., 3, &["A", "B", "C"], &CURVES);
}

fn underdamped_step(time: f64, decay: f64, frequency: f64) -> f64 {
    let angle = frequency * time;
    1. - (-decay * time).exp() * (angle.cos() + decay / frequency * angle.sin())
}

fn sine_response() {
    let plot = Plot::new((0., 6.3), (-1.25, 1.25));
    plot.grid(
        "t [s]",
        "u(t), y(t)",
        &[
            (0., "0"),
            (1., "1"),
            (2., "2"),
            (3., "3"),
            (4., "4"),
            (5., "5"),
            (6., "6"),
        ],
        &[
            (-1., "−1"),
            (-0.5, "−0.5"),
            (0., "0"),
            (0.5, "0.5"),
            (1., "1"),
        ],
    );
    plot.curve(|time| (2. * time).sin(), CURVES[1]);
    plot.curve(|time| 0.5 * (2. * time - PI / 3.).sin(), CURVES[0]);
    legend(
        (569., 52.),
        103.,
        1,
        &["u(t)", "y(t)"],
        &[CURVES[1], CURVES[0]],
    );
}

fn feedback() {
    let ink = Color::Ink;
    let teal = Color::Teal;
    begin();
    circle(182., 124., 25.);
    fill(Color::Background);
    stroke(teal, 3.5, Line::Solid);
    text("Σ", 182., 124., 30., ink, Align::Center);

    begin();
    rect(326., 90., 154., 68.);
    fill(Color::Region);
    stroke(teal, 3.5, Line::Solid);
    text("P(s)", 403., 124., 30., ink, Align::Center);

    arrow((35., 124.), (155., 124.), ink);
    arrow((208., 124.), (324., 124.), ink);
    arrow((482., 124.), (687., 124.), ink);

    path(&[(586., 124.), (586., 271.), (182., 271.)]);
    stroke(teal, 2.7, Line::Solid);
    arrow((182., 271.), (182., 151.), teal);
    marker((586., 124.), 5., teal);
    for (x, y, label) in [
        (67., 91., "R(s)"),
        (247., 91., "E(s)"),
        (626., 91., "Y(s)"),
        (135., 158., "+"),
        (213., 173., "−"),
    ] {
        text(label, x, y, 26., ink, Align::Center);
    }
}

fn first_order_bode() {
    let plot = Plot::log((0.01, 100.), (-43., 4.));
    plot.grid(
        FREQUENCY,
        GAIN,
        &LOG_TICKS,
        &[
            (-40., "−40"),
            (-30., "−30"),
            (-20., "−20"),
            (-10., "−10"),
            (0., "0"),
        ],
    );
    plot.vertical(1., Color::Ink, Line::Dot);
    plot.curve(|omega| -10. * (1. + omega * omega).log10(), CURVES[0]);
    plot.curve(|omega| -20. * omega.log10().max(0.), CURVES[1]);
}

fn resonance_bode() {
    let plot = Plot::log((0.1, 10.), (-42., 17.));
    plot.grid(
        FREQUENCY,
        GAIN,
        &LOG_TICKS[1..4],
        &[
            (-40., "−40"),
            (-30., "−30"),
            (-20., "−20"),
            (-10., "−10"),
            (0., "0"),
            (10., "10"),
        ],
    );
    plot.horizontal(0., Color::Ink, Line::Dot);
    for (damping, style) in [0.1, 0.3, 0.8].into_iter().zip(CURVES) {
        plot.curve(
            |omega| -10. * ((1. - omega * omega).powi(2) + (2. * damping * omega).powi(2)).log10(),
            style,
        );
    }
    legend(
        (553., 52.),
        120.,
        1,
        &["ζ = 0.1", "ζ = 0.3", "ζ = 0.8"],
        &CURVES,
    );
}

fn combined_bode() {
    let plot = Plot::log((0.01, 100.), (-63., -14.));
    plot.grid(
        FREQUENCY,
        GAIN,
        &LOG_TICKS,
        &[
            (-60., "−60"),
            (-50., "−50"),
            (-40., "−40"),
            (-30., "−30"),
            (-20., "−20"),
        ],
    );
    plot.vertical(1., Color::Ink, Line::Dot);
    plot.vertical(10., Color::Ink, Line::Dot);
    plot.curve(
        |omega| 20. * (omega / (1. + omega * omega).sqrt() / (100. + omega * omega).sqrt()).log10(),
        CURVES[0],
    );
    plot.curve(
        |omega| {
            -20. + 20. * omega.log10()
                - 20. * omega.log10().max(0.)
                - 20. * (omega / 10.).log10().max(0.)
        },
        CURVES[1],
    );
}

fn nyquist() {
    let plot = Plot {
        left: 165.,
        top: 49.,
        width: 240.,
        height: 224.,
        ..Plot::new((-2.2, 0.2), (-1.12, 1.12))
    };
    plot.grid(
        "Re L(jω)",
        "Im L(jω)",
        &[
            (-2., "−2"),
            (-1.5, "−1.5"),
            (-1., "−1"),
            (-0.5, "−0.5"),
            (0., "0"),
        ],
        &[
            (-1., "−1"),
            (-0.5, "−0.5"),
            (0., "0"),
            (0.5, "0.5"),
            (1., "1"),
        ],
    );
    plot.horizontal(0., Color::Ink, Line::Solid);
    for (gain, style) in [2., 0.75].into_iter().zip(CURVES) {
        let position = |angle: f64| {
            let radius = gain / 2.;
            (radius * (angle.cos() - 1.), radius * angle.sin())
        };
        plot.parametric(|ratio| position(ratio * TAU), style);
        let angle = PI * 0.64;
        arrow_head(
            plot.at(position(angle - 0.16)),
            plot.at(position(angle)),
            style.0,
        );
    }
    let (x, y) = plot.at((-1., 0.));
    segment(
        (x - 6., y - 6.),
        (x + 6., y + 6.),
        Color::Amber,
        3.5,
        Line::Solid,
    );
    segment(
        (x - 6., y + 6.),
        (x + 6., y - 6.),
        Color::Amber,
        3.5,
        Line::Solid,
    );
    text("(−1, 0)", x + 11., y + 23., 17., Color::Ink, Align::Left);
    legend((439., 49.), 124., 1, &["K = 2", "K = 0.75"], &CURVES);
}

fn gain_margin() {
    let gain = Plot {
        width: 264.,
        ..Plot::log((0.4, 12.), (-41., 16.))
    };
    let phase = Plot {
        left: 429.,
        y: (-255., -27.),
        ..gain
    };
    let ticks = [
        (0.5, "0.5"),
        (1., "1"),
        (11_f64.sqrt(), "3.32"),
        (10., "10"),
    ];
    gain.grid(
        FREQUENCY,
        GAIN,
        &ticks,
        &[
            (-40., "−40"),
            (-30., "−30"),
            (-20., "−20"),
            (-10., "−10"),
            (0., "0"),
            (10., "10"),
        ],
    );
    phase.grid(
        FREQUENCY,
        "Phase [°]",
        &ticks,
        &[
            (-240., "−240"),
            (-180., "−180"),
            (-120., "−120"),
            (-60., "−60"),
        ],
    );

    let crossover = 11_f64.sqrt();
    gain.horizontal(0., Color::Ink, Line::Dot);
    phase.horizontal(-180., Color::Ink, Line::Dot);
    gain.vertical(crossover, Color::Purple, Line::Dash);
    phase.vertical(crossover, Color::Purple, Line::Dash);
    gain.curve(
        |omega| {
            20. * (30.
                / [1_f64, 2., 3.]
                    .iter()
                    .map(|pole| omega.hypot(*pole))
                    .product::<f64>())
            .log10()
        },
        CURVES[0],
    );
    phase.curve(
        |omega| {
            -[1., 2., 3.]
                .iter()
                .map(|pole| (omega / pole).atan().to_degrees())
                .sum::<f64>()
        },
        CURVES[0],
    );
    let (x, y) = gain.at((crossover, -20. * 2_f64.log10()));
    marker((x, y), 5., Color::Purple);
    text("−6 dB", x - 10., y + 31., 17., Color::Ink, Align::Right);
    marker(phase.at((crossover, -180.)), 5., Color::Purple);
}

fn levitation_region() {
    let plot = Plot::new((410., 850.), (13., 39.));
    let boundary = plot.at((500., 500. / 30.));
    let far = plot.at((850., 850. / 30.));
    path(&[
        boundary,
        (boundary.0, plot.top),
        (plot.right(), plot.top),
        far,
    ]);
    close();
    fill(Color::Region);

    plot.grid(
        "Kₚ",
        "Kᴅ",
        &[
            (450., "450"),
            (500., "500"),
            (600., "600"),
            (700., "700"),
            (800., "800"),
        ],
        &[
            (15., "15"),
            (20., "20"),
            (25., "25"),
            (30., "30"),
            (35., "35"),
        ],
    );
    segment(
        boundary,
        (boundary.0, plot.top),
        Color::Teal,
        3.5,
        Line::Dash,
    );
    segment(boundary, far, Color::Teal, 3.5, Line::Dash);
    for (label, point) in [
        ("A", (600., 30.)),
        ("B", (600., 19.)),
        ("C", (500., 25.)),
        ("D", (450., 30.)),
    ] {
        let (x, y) = plot.at(point);
        marker((x, y), 7., Color::Background);
        marker((x, y), 5.5, Color::Purple);
        text(label, x + 11., y - 8., 20., Color::Ink, Align::Left);
    }
}

fn waveform() {
    let plot = Plot {
        left: 8.,
        top: 10.,
        width: 704.,
        height: 318.,
        ..Plot::new((-0.1, 7.), (-0.15, 1.52))
    };
    let response = |time: f64| underdamped_step(time, 0.7, 1.9);
    begin();
    let (x, y) = plot.at((0., 0.));
    move_to(x, y);
    for step in 1..=120 {
        let time = 7. * f64::from(step) / 120.;
        let (x, y) = plot.at((time, response(time)));
        line_to(x, y);
    }
    let (x, y) = plot.at((7., 0.));
    line_to(x, y);
    close();
    fill(Color::Region);

    plot.horizontal(1., Color::Teal, Line::Dash);
    plot.parametric(|ratio| (7. * ratio, response(7. * ratio)), CURVES[0]);
    for time in [0.9, 1.65, 3.3] {
        let point = plot.at((time, response(time)));
        marker(point, 7., Color::Accent);
        marker(point, 4.5, Color::Teal);
    }
}
