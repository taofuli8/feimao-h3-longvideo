"""Shared aspect-ratio / megapixel resolution calculation for MV and talking nodes."""
import math

ASPECT_RATIOS = {
    '1:1 (Square)': (1, 1), '2:3 (Portrait Photo)': (2, 3), '3:2 (Photo)': (3, 2),
    '3:4 (Portrait Standard)': (3, 4), '4:3 (Standard)': (4, 3),
    '9:16 (Portrait Widescreen)': (9, 16), '16:9 (Widescreen)': (16, 9),
    '21:9 (Ultrawide)': (21, 9),
}


def resolve_dimensions(aspect_ratio, megapixels, multiple):
    """Return (width, height) rounded to ``multiple``, same rule as ResolutionSelector."""
    w_ratio, h_ratio = ASPECT_RATIOS.get(aspect_ratio, (9, 16))
    total = float(megapixels) * 1024 * 1024
    scale = math.sqrt(total / (w_ratio * h_ratio))
    step = int(multiple) if int(multiple) > 0 else 32
    return (round(w_ratio * scale / step) * step, round(h_ratio * scale / step) * step)
