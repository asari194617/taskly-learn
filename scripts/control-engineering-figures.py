# /// script
# dependencies = ["matplotlib==3.10.9", "scipy==1.15.3"]
# ///
"""Redraw the control-engineering exercise figures with uv run scripts/control-engineering-figures.py."""

from pathlib import Path

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import Circle, FancyBboxPatch
from scipy import signal


OUTPUT = Path(__file__).resolve().parents[1] / "web/src/assets/control-engineering"
PAPER = "#f3fbfa"
INK = "#214451"
TEAL = "#007e73"
PURPLE = "#6b4bb5"
AMBER = "#a25016"
GRID = "#c6e3e2"

plt.rcParams.update({
    "figure.facecolor": PAPER,
    "axes.facecolor": PAPER,
    "axes.labelcolor": INK,
    "axes.edgecolor": "#95b8bf",
    "axes.spines.top": False,
    "axes.spines.right": False,
    "font.family": "DejaVu Sans",
    "font.size": 13,
    "text.color": INK,
    "xtick.color": INK,
    "ytick.color": INK,
    "legend.facecolor": PAPER,
    "legend.edgecolor": GRID,
    "lines.linewidth": 2.7,
})


def canvas(xlabel, ylabel):
    fig, ax = plt.subplots(figsize=(7.2, 3.4), layout="constrained")
    ax.set(xlabel=xlabel, ylabel=ylabel)
    ax.set_axisbelow(True)
    ax.grid(color=GRID)
    return fig, ax


def save(fig, name, **kwargs):
    fig.savefig(OUTPUT / f"{name}.webp", dpi=150, pil_kwargs={"lossless": True}, **kwargs)
    plt.close(fig)


def arrow(ax, start, end, color=INK):
    ax.annotate("", xy=end, xytext=start, arrowprops={
        "arrowstyle": "-|>", "color": color, "lw": 2, "mutation_scale": 16,
        "shrinkA": 0, "shrinkB": 0,
    })


def time_responses():
    fig, ax = canvas("t [s]", "y(t)")
    t = np.linspace(0, 16, 600)
    for T, label, color, style in zip((1, 3, 5), "ABC", (TEAL, PURPLE, AMBER), ("-", "--", "-.")):
        ax.plot(t, 1 - np.exp(-t / T), label=label, color=color, linestyle=style)
    ax.axvline(1, color=INK, lw=1.1, linestyle=":")
    ax.axhline(1, color=INK, lw=1.1, linestyle=":")
    ax.scatter([1], [1 - np.exp(-1)], color=TEAL, zorder=4)
    ax.set(xlim=(0, 16), ylim=(0, 1.11), xticks=[0, 1, 4, 8, 12, 16])
    ax.legend(loc="lower right", ncols=3)
    save(fig, "step-first-order")

    fig, ax = canvas("t [s]", "y(t)")
    t = np.linspace(0, 12, 600)
    for damping, label, color, style in zip((0.35, 1, 1.45), "ABC", (TEAL, PURPLE, AMBER), ("-", "--", "-.")):
        _, y = signal.step(([1], [1, 2 * damping, 1]), T=t)
        ax.plot(t, y, label=label, color=color, linestyle=style)
    ax.axhline(1, color=INK, lw=1.1, linestyle=":")
    ax.set(xlim=(0, 12), ylim=(0, 1.4), yticks=[0, 0.25, 0.5, 0.75, 1, 1.25])
    ax.legend(loc="lower right", ncols=3)
    save(fig, "step-second-order")

    fig, ax = canvas("t [s]", "u(t), y(t)")
    t = np.linspace(0, 2 * np.pi, 600)
    ax.plot(t, np.sin(2 * t), color=PURPLE, linestyle="--", label="u(t)")
    ax.plot(t, 0.5 * np.sin(2 * t - np.pi / 3), color=TEAL, label="y(t)")
    ax.set(xlim=(0, 6.3), ylim=(-1.25, 1.25), yticks=[-1, -0.5, 0, 0.5, 1])
    ax.legend(loc="upper right")
    save(fig, "sine-response")


def feedback():
    fig, ax = plt.subplots(figsize=(7.2, 3.4))
    fig.subplots_adjust(left=0.04, right=0.96, bottom=0.06, top=0.96)
    ax.set(xlim=(0, 10), ylim=(0, 4.5), aspect="equal")
    ax.axis("off")
    ax.add_patch(Circle((2.5, 3), 0.36, facecolor="white", edgecolor=TEAL, lw=2.5))
    ax.text(2.5, 3, r"$\Sigma$", ha="center", va="center", fontsize=19)
    ax.add_patch(FancyBboxPatch((4.5, 2.5), 2.15, 1, boxstyle="round,pad=0.04,rounding_size=0.14",
                                facecolor="#dcf8f5", edgecolor=TEAL, lw=2.5))
    ax.text(5.575, 3, "$P(s)$", ha="center", va="center", fontsize=23)
    arrow(ax, (0.45, 3), (2.12, 3))
    arrow(ax, (2.88, 3), (4.45, 3))
    arrow(ax, (6.70, 3), (9.55, 3))
    ax.plot([8.15, 8.15, 2.5], [3, 0.9, 0.9], color=TEAL, lw=2)
    arrow(ax, (2.5, 0.9), (2.5, 2.62), color=TEAL)
    ax.scatter([8.15], [3], s=34, color=TEAL, zorder=5)
    for x, y, label in ((0.92, 3.4, "$R(s)$"), (3.45, 3.4, "$E(s)$"), (8.7, 3.4, "$Y(s)$"),
                         (1.81, 2.56, "$+$"), (2.92, 2.24, "$-$")):
        ax.text(x, y, label, ha="center", fontsize=19)
    save(fig, "feedback")


def bode_plots():
    omega = np.geomspace(0.01, 100, 700)
    s = 1j * omega

    fig, ax = canvas(r"$\omega$ [rad/s]", "Gain [dB]")
    gain = 20 * np.log10(np.abs(1 / (1 + s)))
    ax.semilogx(omega, gain, color=TEAL)
    ax.semilogx(omega, -20 * np.maximum(np.log10(omega), 0), color=PURPLE, linestyle="--")
    ax.axvline(1, color=INK, lw=1.1, linestyle=":")
    ax.set(xlim=(0.01, 100), ylim=(-43, 4), yticks=[-40, -30, -20, -10, 0])
    save(fig, "bode-first-order")

    fig, ax = canvas(r"$\omega$ [rad/s]", "Gain [dB]")
    omega_small = np.geomspace(0.1, 10, 700)
    for zeta, color, style in zip((0.1, 0.3, 0.8), (TEAL, PURPLE, AMBER), ("-", "--", "-.")):
        response = 1 / (1 - omega_small ** 2 + 2j * zeta * omega_small)
        ax.semilogx(omega_small, 20 * np.log10(np.abs(response)), label=rf"$\zeta={zeta}$",
                    color=color, linestyle=style)
    ax.axhline(0, color=INK, lw=1.1, linestyle=":")
    ax.set(xlim=(0.1, 10), ylim=(-42, 17), xticks=[0.1, 1, 10], yticks=[-40, -30, -20, -10, 0, 10])
    ax.legend(loc="upper right")
    save(fig, "bode-resonance")

    fig, ax = canvas(r"$\omega$ [rad/s]", "Gain [dB]")
    response = s / ((s + 1) * (s + 10))
    approx = -20 + 20 * np.log10(omega) - 20 * np.maximum(np.log10(omega), 0)
    approx -= 20 * np.maximum(np.log10(omega / 10), 0)
    ax.semilogx(omega, 20 * np.log10(np.abs(response)), color=TEAL)
    ax.semilogx(omega, approx, color=PURPLE, linestyle="--")
    for corner in (1, 10):
        ax.axvline(corner, color=INK, lw=1.1, linestyle=":")
    ax.set(xlim=(0.01, 100), ylim=(-63, -14), yticks=[-60, -50, -40, -30, -20])
    save(fig, "bode-combined")


def stability():
    fig, ax = canvas(r"$\mathrm{Re}\,L(j\omega)$", r"$\mathrm{Im}\,L(j\omega)$")
    theta = np.linspace(0, 2 * np.pi, 600)
    for k, color, style in ((2, TEAL, "-"), (0.75, PURPLE, "--")):
        radius = k / 2
        # The arc starts at the origin and follows increasing frequency from −∞ to +∞.
        ax.plot(radius * (np.cos(theta) - 1), radius * np.sin(theta), color=color,
                linestyle=style, label=f"K = {k:g}")
        angle = np.pi * 0.64
        arrow(ax, (radius * (np.cos(angle - 0.16) - 1), radius * np.sin(angle - 0.16)),
              (radius * (np.cos(angle) - 1), radius * np.sin(angle)), color)
    ax.axhline(0, color=INK, lw=1.1)
    ax.scatter([-1], [0], marker="x", color=AMBER, s=100, linewidths=2.8, zorder=4)
    ax.annotate("(−1, 0)", (-1, 0), xytext=(-11, -23), textcoords="offset points")
    ax.set(xlim=(-2.2, 0.2), ylim=(-1.12, 1.12), aspect="equal", xticks=[-2, -1.5, -1, -0.5, 0],
           yticks=[-1, -0.5, 0, 0.5, 1])
    ax.legend(loc="upper left", bbox_to_anchor=(1, 1))
    save(fig, "nyquist")

    fig, (gain, phase) = plt.subplots(1, 2, figsize=(7.2, 3.4), layout="constrained")
    omega = np.geomspace(0.4, 12, 700)
    s = 1j * omega
    response = 30 / ((s + 1) * (s + 2) * (s + 3))
    omega_p = np.sqrt(11)
    for ax, values, label, reference, limits in (
        (gain, 20 * np.log10(np.abs(response)), "Gain [dB]", 0, (-41, 16)),
        (phase, np.rad2deg(np.unwrap(np.angle(response))), "Phase [°]", -180, (-255, -27)),
    ):
        ax.semilogx(omega, values, color=TEAL)
        ax.set(xlabel=r"$\omega$ [rad/s]", ylabel=label, xlim=(0.4, 12),
               ylim=limits, xticks=[0.5, 1, 3.32, 10], xticklabels=["0.5", "1", "3.32", "10"])
        ax.tick_params(axis="x", which="minor", bottom=False)
        ax.grid(color=GRID)
        ax.axhline(reference, color=INK, lw=1.1, linestyle=":")
        ax.axvline(omega_p, color=PURPLE, lw=1.6, linestyle="--")
    gain.scatter([omega_p], [-20 * np.log10(2)], s=46, color=PURPLE, zorder=4)
    gain.annotate("−6 dB", (omega_p, -20 * np.log10(2)), xytext=(-12, -23),
                  ha="right", textcoords="offset points", fontsize=12)
    phase.scatter([omega_p], [-180], s=46, color=PURPLE, zorder=4)
    phase.set_yticks([-240, -180, -120, -60])
    save(fig, "gain-margin")

    fig, ax = canvas(r"$K_\mathrm{P}$", r"$K_\mathrm{D}$")
    kp = np.linspace(500, 850, 300)
    ax.fill_between(kp, kp / 30, 39, color="#c2efdf", zorder=1)
    ax.plot([500, 500], [500 / 30, 39], color=TEAL, ls="--")
    ax.plot(kp, kp / 30, color=TEAL, ls="--")
    for label, x, y in (("A", 600, 30), ("B", 600, 19), ("C", 500, 25), ("D", 450, 30)):
        ax.scatter([x], [y], color=PURPLE, edgecolor=PAPER, linewidth=1.5, s=70, zorder=5)
        ax.annotate(label, (x, y), xytext=(8, 4), textcoords="offset points", weight="bold")
    ax.set(xlim=(410, 850), ylim=(13, 39), xticks=[450, 500, 600, 700, 800],
           yticks=[15, 20, 25, 30, 35])
    save(fig, "levitation-region")


def waveform():
    fig, ax = plt.subplots(figsize=(620 / 150, 320 / 150))
    fig.subplots_adjust(0, 0, 1, 1)
    t = np.linspace(0, 7, 400)
    y = 1 - np.exp(-t * 0.7) * (np.cos(1.9 * t) + (0.7 / 1.9) * np.sin(1.9 * t))
    ax.plot(t, y, color="#00a89f", lw=4)
    ax.fill_between(t, 0, y, color="#35caba", alpha=0.19)
    ax.axhline(1, color="#3a8e91", lw=2, linestyle=(0, (3, 4)))
    for marker in (0.9, 1.65, 3.3):
        ax.scatter([marker], [np.interp(marker, t, y)], s=52, color="#006c6c", edgecolor="#bff8ee",
                   linewidth=1.7, zorder=4)
    ax.set(xlim=(-0.1, 7), ylim=(-0.15, 1.52))
    ax.axis("off")
    save(fig, "waveform", transparent=True)


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    time_responses()
    feedback()
    bode_plots()
    stability()
    waveform()
