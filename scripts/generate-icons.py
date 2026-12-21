#!/usr/bin/env python3
"""
Generate crisp anti-aliased RGBA PNG icons (16, 32, 48, 128) for StreamLens
using Python 3 standard library only (zero Pillow/ImageMagick dependency).
Design: Apple-grade obsidian rounded squircle with luminous optical lens + HLS signal rings.
"""

import math
import os
import struct
import zlib

SIZES = (16, 32, 48, 128)
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")


def png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    chunk = chunk_type + data
    crc = zlib.crc32(chunk) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk + struct.pack(">I", crc)


def write_png(path: str, width: int, height: int, rgba_bytes: bytes) -> None:
    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)  # Filter type 0 (None)
        raw_rows.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    compressed = zlib.compress(bytes(raw_rows), level=9)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", ihdr)
        + png_chunk(b"IDAT", compressed)
        + png_chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = clamp((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def sample_pixel(u: float, v: float) -> tuple[float, float, float, float]:
    """Evaluate StreamLens icon at normalized coordinates u, v in [-1, 1]."""
    # Superellipse squircle mask (Apple icon geometry)
    ax, ay = abs(u), abs(v)
    n = 4.6
    sq_dist = (ax ** n + ay ** n) ** (1.0 / n)
    alpha = 1.0 - smoothstep(0.90, 0.96, sq_dist)
    if alpha <= 0.001:
        return (0.0, 0.0, 0.0, 0.0)

    # Obsidian gradient base with subtle cobalt glow at top-left
    r = 10.0 + 14.0 * clamp(1.0 - (v + 1.0) * 0.5)
    g = 13.0 + 18.0 * clamp(1.0 - (v + 1.0) * 0.5)
    b = 20.0 + 34.0 * clamp(1.0 - math.hypot(u + 0.25, v + 0.35) * 0.65)

    # Subtle glass rim highlight
    rim = smoothstep(0.82, 0.89, sq_dist) * (1.0 - smoothstep(0.89, 0.95, sq_dist))
    r += rim * 48.0
    g += rim * 76.0
    b += rim * 115.0

    # Optical lens rings (centered)
    dist = math.hypot(u, v)

    # Outer cyan/blue lens ring
    outer_ring = 1.0 - smoothstep(0.045, 0.085, abs(dist - 0.54))
    # Inner signal ring
    inner_ring = 1.0 - smoothstep(0.03, 0.065, abs(dist - 0.31))
    # Core luminous play/aperture iris dot
    core = 1.0 - smoothstep(0.11, 0.17, dist)

    # Subtle angular lens sheen
    angle = math.atan2(v, u)
    sheen = 0.55 + 0.45 * math.cos(angle + 0.85)

    # Blend outer cobalt-cyan ring
    if outer_ring > 0.0:
        or_r = 18.0 + 62.0 * sheen
        or_g = 148.0 + 74.0 * sheen
        or_b = 255.0
        r = r * (1.0 - outer_ring) + or_r * outer_ring
        g = g * (1.0 - outer_ring) + or_g * outer_ring
        b = b * (1.0 - outer_ring) + or_b * outer_ring

    # Blend inner crisp sky ring
    if inner_ring > 0.0:
        t = inner_ring * 0.82
        r = r * (1.0 - t) + 115.0 * t
        g = g * (1.0 - t) + 218.0 * t
        b = b * (1.0 - t) + 255.0 * t

    # Blend luminous core
    if core > 0.0:
        r = r * (1.0 - core) + 235.0 * core
        g = g * (1.0 - core) + 248.0 * core
        b = b * (1.0 - core) + 255.0 * core

    return (clamp(r / 255.0), clamp(g / 255.0), clamp(b / 255.0), alpha)


def render_icon(size: int) -> bytes:
    """Render icon with 3x3 supersampling for clean anti-aliased edges."""
    out = bytearray(size * size * 4)
    samples = 3
    inv_s2 = 1.0 / (samples * samples)
    for y in range(size):
        for x in range(size):
            sr = sg = sb = sa = 0.0
            for sy in range(samples):
                for sx in range(samples):
                    px = (x + (sx + 0.5) / samples) / size * 2.0 - 1.0
                    py = (y + (sy + 0.5) / samples) / size * 2.0 - 1.0
                    cr, cg, cb, ca = sample_pixel(px, py)
                    sr += cr * ca
                    sg += cg * ca
                    sb += cb * ca
                    sa += ca
            sa *= inv_s2
            if sa > 0.0001:
                sr = clamp(sr * inv_s2 / sa)
                sg = clamp(sg * inv_s2 / sa)
                sb = clamp(sb * inv_s2 / sa)
            idx = (y * size + x) * 4
            out[idx] = int(round(sr * 255))
            out[idx + 1] = int(round(sg * 255))
            out[idx + 2] = int(round(sb * 255))
            out[idx + 3] = int(round(sa * 255))
    return bytes(out)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    for size in SIZES:
        path = os.path.join(OUT_DIR, f"icon-{size}.png")
        write_png(path, size, size, render_icon(size))
        print(f"Generated {path} ({size}x{size})")


if __name__ == "__main__":
    main()
