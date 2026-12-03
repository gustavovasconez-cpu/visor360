#!/usr/bin/env python3
"""Extract a looping 360° frame set from a walk-around video.

FFmpeg decodes and encodes. Numpy estimates the spin: where the lap closes,
how far the camera has walked (horizontal phase correlation), which neighbor
is sharpest, and a light shake correction. With --mask-plates it also covers
the middle characters of a plate it can see. Masking is off unless you ask.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np


ANALYSIS_FPS = 8
ANALYSIS_WIDTH = 72
# Per-frame walk step stays between these fractions of the typical shift.
# Phase correlation only sees a sideways slide. On the flat front and rear the
# car still turns, but the slide is tiny, so an unclamped sum would skip those
# faces. The floor keeps them; the cap stops one fast pass from eating the lap.
SPEED_FLOOR = 0.8
SPEED_CAP = 1.6


def run(cmd, *, capture=False):
    result = subprocess.run(
        cmd,
        check=False,
        stdout=subprocess.PIPE if capture else None,
        stderr=subprocess.PIPE if capture else None,
    )
    if result.returncode != 0:
        err = (result.stderr or b"").decode("utf-8", "replace")
        raise RuntimeError(f"Command failed ({result.returncode}): {' '.join(cmd)}\n{err}")
    return result


def ffprobe_video(path):
    result = run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-show_entries",
            "stream=codec_type,width,height",
            "-show_entries",
            "stream_side_data=rotation",
            "-of",
            "json",
            str(path),
        ],
        capture=True,
    )
    info = json.loads(result.stdout.decode("utf-8"))
    duration = float(info["format"]["duration"])
    video = next(s for s in info["streams"] if s.get("codec_type") == "video")
    width = int(video["width"])
    height = int(video["height"])
    rotation = 0.0
    for stream in info["streams"]:
        for side in stream.get("side_data_list") or []:
            if "rotation" in side:
                rotation = float(side["rotation"])
    return duration, width, height, rotation


def rotation_filter(rotation):
    """Filter that applies the file's display-matrix rotation."""
    r = int(round(rotation)) % 360
    if r > 180:
        r -= 360
    if r == 0:
        return None
    # FFmpeg's display-matrix "rotation -90" is corrected with 90° CW (transpose=1).
    if r in (-90, 270):
        return "transpose=1"
    if r in (90, -270):
        return "transpose=2"
    if r in (180, -180):
        return "transpose=1,transpose=1"
    return None


def rotated_size(width, height, rotation):
    r = abs(int(round(rotation))) % 180
    if r == 90:
        return height, width
    return width, height


def even(value):
    value = int(value)
    if value < 2:
        return 2
    return value if value % 2 == 0 else value - 1


def load_analysis(video, rot_filter, fps, width):
    """One decode: small grayscale frames for the geometry, not for publishing."""
    vf = []
    if rot_filter:
        vf.append(rot_filter)
    vf.append(f"fps={fps}")
    vf.append(f"scale={width}:-2")
    vf.append("format=gray")
    proc = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-noautorotate",
            "-i",
            str(video),
            "-vf",
            ",".join(vf),
            "-f",
            "rawvideo",
            "-pix_fmt",
            "gray",
            "pipe:1",
        ],
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", "replace")
        raise RuntimeError(f"Could not read analysis frames\n{err}")
    # The scaled height is even because of scale=-2. Recover it from the byte count.
    raw = proc.stdout
    # Probe one frame's height by asking ffprobe is slower; derive from a 1-frame run
    # is unnecessary if we read the scale from a tiny header. Ask ffmpeg via the
    # first frame dimensions with a second, cheap probe of the filter graph.
    height = _scaled_height(video, rot_filter, width)
    frame_bytes = width * height
    if frame_bytes <= 0 or len(raw) < frame_bytes:
        raise RuntimeError("Analysis decode returned no frames")
    count = len(raw) // frame_bytes
    gray = np.frombuffer(raw, dtype=np.uint8, count=count * frame_bytes)
    gray = gray.reshape(count, height, width).astype(np.float32)
    times = np.arange(count, dtype=np.float64) / fps
    return times, gray


def _scaled_height(video, rot_filter, width):
    """Height of one frame after the same scale the analysis pass uses."""
    vf = []
    if rot_filter:
        vf.append(rot_filter)
    vf.append(f"scale={width}:-2")
    proc = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-noautorotate",
            "-i",
            str(video),
            "-frames:v",
            "1",
            "-vf",
            ",".join(vf),
            "-f",
            "image2pipe",
            "-c:v",
            "ppm",
            "pipe:1",
        ],
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if proc.returncode != 0 or not proc.stdout.startswith(b"P6"):
        err = proc.stderr.decode("utf-8", "replace")
        raise RuntimeError(f"Could not measure analysis size\n{err}")
    # PPM header: P6, then "W H", then maxval.
    dims = proc.stdout.split(b"\n", 2)[1].split()
    return int(dims[1])


def ncc(a, b):
    a = a - a.mean()
    b = b - b.mean()
    denom = float(np.sqrt((a * a).sum() * (b * b).sum()))
    if denom == 0:
        return 0.0
    return float((a * b).sum() / denom)


def blur3(img):
    padded = np.pad(img, 1, mode="edge")
    return (
        padded[:-2, 1:-1]
        + padded[2:, 1:-1]
        + padded[1:-1, :-2]
        + padded[1:-1, 2:]
        + 4.0 * padded[1:-1, 1:-1]
    ) / 8.0


def smooth(values, window):
    window = max(1, int(window))
    if window == 1 or len(values) < 3:
        return np.asarray(values, dtype=np.float64)
    kernel = np.ones(window, dtype=np.float64) / window
    return np.convolve(np.asarray(values, dtype=np.float64), kernel, mode="same")


def detect_loop(times, gray, duration):
    """Find where the walk returns to the opening view, after about half the clip.

    The returned end is exclusive: that frame matches the start, so it is not
    part of the published sequence.
    """
    count = len(times)
    if count < 12:
        return 0.0, float(times[-1]) if count else duration, "too few frames; using the whole video", 0, max(count - 1, 0)

    hint = 0.8 if duration > 4 else 0.0
    start_i = int(np.argmin(np.abs(times - hint)))
    soft = np.stack([blur3(frame) for frame in gray])
    refs = soft[start_i : min(start_i + 3, count)]
    scores = np.empty(count, dtype=np.float64)
    for i in range(count):
        scores[i] = np.mean([ncc(ref, soft[i]) for ref in refs])
    smoothed = smooth(scores, 5)

    half_i = int(np.searchsorted(times, duration * 0.5, side="left"))
    mid_lo = int(count * 0.28)
    mid_hi = int(count * 0.72)
    dip_i = mid_lo + int(np.argmin(smoothed[mid_lo:mid_hi]))
    search_from = max(half_i, dip_i)
    if search_from >= count - 1:
        search_from = max(count // 2, 1)
    region = smoothed.copy()
    region[:search_from] = -2.0
    peak_i = int(np.argmax(region))
    lo = max(search_from, peak_i - 3)
    hi = min(count, peak_i + 4)
    end_i = lo + int(np.argmax(scores[lo:hi]))
    best = float(scores[end_i])
    start_t = float(times[start_i])
    end_t = float(times[end_i])
    if best < 0.18 or end_t <= start_t + 1.0:
        return (
            0.0,
            duration,
            f"best match was weak (ncc={best:.2f}); using the whole video",
            0,
            count - 1,
        )
    how = (
        f"frame most like {start_t:.2f}s after half the video "
        f"and after the opposite side ({float(times[dip_i]):.2f}s); "
        f"best return at {end_t:.2f}s (ncc={best:.2f}), used as exclusive end"
    )
    return start_t, end_t, how, start_i, end_i


def phase_shifts(frames):
    """Horizontal and vertical shift from frame i to i+1, in pixels.

    Sub-pixel phase correlation (numpy FFT). A Hann window keeps the edges
    from dominating the peak.
    """
    count, height, width = frames.shape
    window = np.outer(np.hanning(height), np.hanning(width)).astype(np.float32)
    dx = np.zeros(count - 1, dtype=np.float64)
    dy = np.zeros(count - 1, dtype=np.float64)
    limit_x = width * 0.35
    limit_y = height * 0.35
    for i in range(count - 1):
        a = frames[i]
        b = frames[i + 1]
        fa = np.fft.rfft2((a - a.mean()) * window)
        fb = np.fft.rfft2((b - b.mean()) * window)
        cross = fa * np.conj(fb)
        cross /= np.maximum(np.abs(cross), 1e-8)
        corr = np.fft.irfft2(cross, s=a.shape)
        iy, ix = np.unravel_index(int(np.argmax(corr)), corr.shape)
        sx = ix + _parab(corr, iy, ix, axis="x")
        sy = iy + _parab(corr, iy, ix, axis="y")
        if sx > width / 2:
            sx -= width
        if sy > height / 2:
            sy -= height
        if abs(sx) > limit_x:
            sx = 0.0
        if abs(sy) > limit_y:
            sy = 0.0
        dx[i] = sx
        dy[i] = sy
    return _median3(dx), _median3(dy)


def _parab(corr, iy, ix, axis):
    height, width = corr.shape
    if axis == "x":
        vm = corr[iy, (ix - 1) % width]
        v0 = corr[iy, ix]
        vp = corr[iy, (ix + 1) % width]
    else:
        vm = corr[(iy - 1) % height, ix]
        v0 = corr[iy, ix]
        vp = corr[(iy + 1) % height, ix]
    denom = float(vm - 2 * v0 + vp)
    if abs(denom) < 1e-8:
        return 0.0
    return float(np.clip(0.5 * (vm - vp) / denom, -0.6, 0.6))


def _median3(values):
    padded = np.pad(values, 1, mode="edge")
    stacked = np.vstack([padded[:-2], padded[1:-1], padded[2:]])
    return np.median(stacked, axis=0)


def laplacian_variance(img):
    lap = (
        img[1:-1, 2:]
        + img[1:-1, :-2]
        + img[2:, 1:-1]
        + img[:-2, 1:-1]
        - 4.0 * img[1:-1, 1:-1]
    )
    return float(lap.var())


def rotation_progress(dx, start_i, end_i):
    """Cumulative walk from start_i to end_i, one entry per analysis frame.

    Returns None when the shifts are too small to trust (caller uses time).
    Index 0 is the start frame. The last index is the exclusive end frame.
    """
    seg = np.array(dx[start_i:end_i], dtype=np.float64)
    if seg.size < 4:
        return None
    if float(seg.sum()) < 0:
        seg = -seg
    positive = seg[seg > 0.25]
    if positive.size < 4:
        return None
    typical = float(np.median(positive))
    if typical < 0.35:
        return None
    speed = np.clip(seg, SPEED_FLOOR * typical, SPEED_CAP * typical)
    return np.concatenate([[0.0], np.cumsum(speed)])


def indexes_from_progress(progress, count):
    total = float(progress[-1])
    if total <= 0:
        return None
    targets = np.linspace(0.0, total, count, endpoint=False)
    indexes = []
    last = len(progress) - 1  # exclusive end, not a published frame
    for target in targets:
        idx = int(np.searchsorted(progress, target, side="left"))
        indexes.append(min(idx, last - 1 if last else 0))
    return indexes


def time_indexes(start_i, end_i, count):
    if end_i <= start_i:
        return [start_i] * count
    spots = np.linspace(start_i, end_i, count, endpoint=False)
    return [int(round(s)) for s in spots]


def pin_closing_frame(indexes, end_i, sharp):
    """Put the last frame just before the view that matches the start."""
    indexes = [int(i) for i in indexes]
    if len(indexes) < 2:
        return indexes
    hi = end_i - 1
    lo = max(indexes[-2] + 1, hi - 3, indexes[0])
    if lo > hi:
        lo = max(indexes[0], hi)
    indexes[-1] = max(range(lo, hi + 1), key=lambda i: sharp[i])
    return indexes


def rebalance_stalls(indexes, end_i, ratio=2.2):
    """Move samples into a stall where the shift proxy stopped moving.

    A fast side of the car still keeps more frames. Only a gap much larger
    than the typical step is filled, a third of the way per pass.
    """
    indexes = [int(i) for i in indexes]
    last = max(end_i - 1, indexes[0] if indexes else 0)
    for _ in range(12):
        gaps = [indexes[i + 1] - indexes[i] for i in range(len(indexes) - 1)]
        if not gaps:
            break
        med = float(np.median(gaps))
        if med < 1:
            break
        big = int(np.argmax(gaps))
        if gaps[big] <= ratio * med:
            break
        step = max(1, gaps[big] // 3)
        dest = min(indexes[big] + step, indexes[big + 1] - 1, last)
        if dest <= indexes[big]:
            break
        indexes[big] = dest
        for j in range(1, len(indexes)):
            if indexes[j] <= indexes[j - 1]:
                indexes[j] = min(last, indexes[j - 1] + 1)
    return indexes


def pick_sharpest(indexes, sharp):
    """Replace each sample with the sharpest neighbor that still belongs to it."""
    chosen = []
    last = len(sharp) - 1
    for n, idx in enumerate(indexes):
        prev_i = indexes[n - 1] if n else idx
        next_i = indexes[n + 1] if n + 1 < len(indexes) else idx
        lo = max(0, idx - 2, (prev_i + idx) // 2)
        hi = min(last, idx + 2, (idx + next_i) // 2)
        if hi < lo:
            lo, hi = idx, idx
        best = max(range(lo, hi + 1), key=lambda i: sharp[i])
        chosen.append(best)
    used = set()
    unique = []
    for idx in chosen:
        if idx in used:
            for delta in range(1, 5):
                for cand in (idx + delta, idx - delta):
                    if 0 <= cand <= last and cand not in used:
                        idx = cand
                        break
                else:
                    continue
                break
        used.add(idx)
        unique.append(idx)
    return unique


def jitter_at(dx, dy, indexes):
    """High-frequency camera shake, in analysis pixels, at the chosen frames.

    The slow drift is the walk itself and is left alone.
    """
    cx = np.concatenate([[0.0], np.cumsum(dx)])
    cy = np.concatenate([[0.0], np.cumsum(dy)])
    window = 5  # ~0.6 s at 8 fps
    jx = cx - smooth(cx, window)
    jy = cy - smooth(cy, window)
    take = np.array(indexes, dtype=int)
    return jx[take], jy[take]


def crop_box(rot_w, rot_h, shift_x, shift_y, margin=0.03):
    """Inset crop that can slide a little to cancel shake. Returns w:h:x:y."""
    crop_w = even(rot_w * (1 - 2 * margin))
    crop_h = even(rot_h * (1 - 2 * margin))
    base_x = (rot_w - crop_w) // 2
    base_y = (rot_h - crop_h) // 2
    # shift_* is in full-frame pixels. Follow the content so the car stays put.
    x = int(round(base_x + shift_x))
    y = int(round(base_y + shift_y))
    x = max(0, min(x, rot_w - crop_w))
    y = max(0, min(y, rot_h - crop_h))
    return f"{crop_w}:{crop_h}:{x}:{y}"


def build_filter(rot_filter, out_w, crop):
    parts = []
    if rot_filter:
        parts.append(rot_filter)
    if crop:
        parts.append("crop=" + crop)
    parts.append(f"scale={out_w}:-2")
    return ",".join(parts)


def extract_png(video, t, dest, rot_filter, out_w, crop):
    # -ss after -i so the frame is the one at t, not the previous keyframe.
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-noautorotate",
        "-i",
        str(video),
        "-ss",
        f"{t:.4f}",
        "-frames:v",
        "1",
        "-vf",
        build_filter(rot_filter, out_w, crop),
        "-update",
        "1",
        str(dest),
    ]
    run(cmd, capture=True)


def load_rgb(path):
    width, height = image_size(path)
    raw = subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(path),
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "pipe:1",
        ]
    )
    return np.frombuffer(raw, dtype=np.uint8).reshape(height, width, 3).copy()


def save_rgb(path, rgb):
    height, width, _ = rgb.shape
    header = f"P6\n{width} {height}\n255\n".encode("ascii")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "image2pipe",
            "-c:v",
            "ppm",
            "-i",
            "pipe:0",
            str(path),
        ],
        input=header + rgb.tobytes(),
        check=True,
    )


def _plate_components(mask):
    """Bounding boxes of True regions. mask is small (half the lower frame)."""
    height, width = mask.shape
    labels = np.zeros((height, width), dtype=np.int32)
    parent = [0]

    def find(node):
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    count = 0
    for y in range(height):
        row = mask[y]
        lab = labels[y]
        above = labels[y - 1] if y else None
        for x in range(width):
            if not row[x]:
                continue
            left = lab[x - 1] if x else 0
            up = int(above[x]) if above is not None else 0
            if left and up:
                a, b = find(left), find(up)
                if a != b:
                    parent[max(a, b)] = min(a, b)
                lab[x] = min(a, b)
            elif left or up:
                lab[x] = find(left or up)
            else:
                count += 1
                parent.append(count)
                lab[x] = count
    boxes = {}
    for y in range(height):
        for x in range(width):
            value = labels[y, x]
            if not value:
                continue
            root = find(value)
            box = boxes.get(root)
            if box is None:
                boxes[root] = [x, y, x, y]
            else:
                box[0] = min(box[0], x)
                box[1] = min(box[1], y)
                box[2] = max(box[2], x)
                box[3] = max(box[3], y)
    return list(boxes.values())


def _character_blobs(rgb):
    """Dark glyphs on a light background, in the lower part of the frame.

    Each blob is (x, y, w, h). The country line and the grille are shorter or
    sit on a dark field, so they drop out here.
    """
    height, width, _ = rgb.shape
    gray = rgb.mean(axis=2)
    y0 = int(height * 0.46)
    dark = gray < 100
    dark[:y0] = False
    blobs = []
    for x0, yy0, x1, y1 in _plate_components(dark[y0:]):
        w = x1 - x0 + 1
        h = y1 - yy0 + 1
        # Short glyphs still count: a plate cut by the frame edge is only partly in view.
        if not (6 <= w <= 70 and 26 <= h <= 110):
            continue
        if h / float(w) > 6.5 or w / float(h) > 2.4:
            continue
        cy = y0 + yy0
        above = gray[max(0, cy - 8) : cy, x0 : x0 + w]
        if above.size == 0 or float(np.median(above)) < 145:
            continue
        blobs.append((int(x0), int(cy), int(w), int(h)))
    return blobs


def _y_bands(blobs):
    """Split blobs that sit on different rows. A grille mark must not break the plate."""
    if not blobs:
        return []
    ordered = sorted(blobs, key=lambda blob: blob[1])
    typical = float(np.median([blob[3] for blob in ordered]))
    bands = [[ordered[0]]]
    for blob in ordered[1:]:
        if blob[1] - bands[-1][-1][1] > typical:
            bands.append([blob])
        else:
            bands[-1].append(blob)
    return bands


def _best_glyph_line(blobs):
    """The straight row of 5–8 big glyphs. None when this frame has no plate."""
    best = None
    seen = set()
    for band in _y_bands(blobs):
        for seed in band:
            similar = [
                blob
                for blob in band
                if seed[3] * 0.60 <= blob[3] <= seed[3] * 1.45
            ]
            similar.sort(key=lambda blob: blob[0])
            if len(similar) < 4:
                continue
            key = (similar[0][0], len(similar), similar[-1][0])
            if key in seen:
                continue
            seen.add(key)
            count = len(similar)
            for i in range(count):
                for j in range(i + 3, min(count, i + 9)):
                    group = similar[i : j + 1]
                    heights = np.array([blob[3] for blob in group], dtype=np.float64)
                    if heights.max() > heights.min() * 1.75:
                        continue
                    centers_x = np.array([blob[0] + blob[2] / 2.0 for blob in group])
                    centers_y = np.array([blob[1] + blob[3] / 2.0 for blob in group])
                    span = float(centers_x[-1] - centers_x[0])
                    if span < 60 or span > 560:
                        continue
                    gaps = np.diff(centers_x)
                    if float(gaps.max()) > float(np.median(gaps)) * 2.6:
                        continue
                    slope = np.polyfit(centers_x, centers_y, 1)
                    error = float(np.max(np.abs(np.polyval(slope, centers_x) - centers_y)))
                    if error > max(14.0, float(heights.min()) * 0.55):
                        continue
                    # The country name is a short row with the big characters under it.
                    x0 = group[0][0]
                    x1 = group[-1][0] + group[-1][2]
                    y_base = max(blob[1] + blob[3] for blob in group)
                    taller_below = False
                    for blob in blobs:
                        if blob[1] < y_base - 4:
                            continue
                        if blob[0] + blob[2] < x0 or blob[0] > x1:
                            continue
                        if blob[3] > float(np.median(heights)) * 1.6:
                            taller_below = True
                            break
                    if taller_below:
                        continue
                    # Tall glyphs outrank the smaller country line above them.
                    score = len(group) * float(np.median(heights)) - error
                    if best is None or score > best[0]:
                        best = (score, group)
    return None if best is None else best[1]


def mask_plate(rgb):
    """Cover every glyph except the first and the last. Returns True if it did."""
    glyphs = _best_glyph_line(_character_blobs(rgb))
    if not glyphs:
        return False
    height, width, _ = rgb.shape
    chips = []
    for left, right in zip(glyphs, glyphs[1:]):
        gap = rgb[left[1] + 3 : left[1] + left[3] - 3, left[0] + left[2] + 1 : right[0]]
        if gap.size:
            chips.append(gap.reshape(-1, 3))
    if chips:
        color = np.median(np.concatenate(chips), axis=0)
    else:
        color = np.array([220, 220, 220], dtype=np.float64)
    for index in range(1, len(glyphs) - 1):
        prev, cur, nxt = glyphs[index - 1], glyphs[index], glyphs[index + 1]
        # The slot runs from the gap before this glyph to the gap after it,
        # so a sliver of the character cannot survive between the boxes.
        x0 = (prev[0] + prev[2] + cur[0]) // 2
        x1 = (cur[0] + cur[2] + nxt[0]) // 2
        y0 = cur[1] - 2
        y1 = cur[1] + cur[3] + 3
        x0, y0 = max(0, x0), max(0, y0)
        x1, y1 = min(width, x1), min(height, y1)
        if x1 > x0 and y1 > y0:
            rgb[y0:y1, x0:x1] = color
    return True


def encode_webp(src, dest, quality, width=None):
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(src),
    ]
    if width:
        cmd += ["-vf", f"scale={width}:-2"]
    cmd += ["-quality", str(quality), "-compression_level", "4", str(dest)]
    run(cmd, capture=True)


def image_size(path):
    result = run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "json",
            str(path),
        ],
        capture=True,
    )
    stream = json.loads(result.stdout.decode("utf-8"))["streams"][0]
    return int(stream["width"]), int(stream["height"])


def dir_bytes(path):
    return sum(p.stat().st_size for p in Path(path).glob("*") if p.is_file())


def plan_frames(times, gray, dx, dy, start_i, end_i, count):
    """Return (frame_indexes, sampling_name) inside the loop, end excluded."""
    span = end_i - start_i
    progress = rotation_progress(dx, start_i, end_i) if span >= count else None
    if progress is None:
        indexes = time_indexes(start_i, end_i, count)
        sampling = "time"
    else:
        indexes = indexes_from_progress(progress, count)
        if indexes is None:
            indexes = time_indexes(start_i, end_i, count)
            sampling = "time"
        else:
            sampling = "angle"
    sharp = np.array([laplacian_variance(frame) for frame in gray])
    end_i = max(end_i, start_i + 1)
    indexes = [min(max(i, start_i), end_i - 1) for i in indexes]
    indexes = pick_sharpest(indexes, sharp)
    indexes = [min(max(i, start_i), end_i - 1) for i in indexes]
    # The sideways-shift proxy under-counts the flat front, so the lap would
    # otherwise stop a second before the view actually matches the start.
    indexes = pin_closing_frame(indexes, end_i, sharp)
    indexes = rebalance_stalls(indexes, end_i)
    indexes = [min(max(i, start_i), end_i - 1) for i in indexes]
    return indexes, sampling, sharp


def closure_scores(gray, start_i, indexes):
    if not indexes:
        return 0.0, 0.0
    a = blur3(gray[start_i])
    step = ncc(a, blur3(gray[indexes[1]])) if len(indexes) > 1 else 0.0
    end = ncc(a, blur3(gray[indexes[-1]]))
    return step, end


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Extract a looping 360° frame set from a walk-around video."
    )
    parser.add_argument("input", type=Path, help="Source video")
    parser.add_argument("output", type=Path, help="Output folder (e.g. cars/fortuner)")
    parser.add_argument("--frames", type=int, default=36, help="Number of frames (default 36)")
    parser.add_argument("--start", type=float, default=None, help="Loop start in seconds")
    parser.add_argument("--end", type=float, default=None, help="Loop end in seconds (exclusive)")
    parser.add_argument(
        "--width",
        type=int,
        default=1280,
        help="Desktop frame width in pixels (capped to the source width)",
    )
    parser.add_argument(
        "--mobile-width",
        type=int,
        default=640,
        help="Mobile frame width in pixels (default 640)",
    )
    parser.add_argument("--quality", type=int, default=80, help="WebP quality 0-100 (default 80)")
    parser.add_argument(
        "--mask-plates",
        action="store_true",
        help="Cover the middle characters of each plate. Off by default.",
    )
    args = parser.parse_args(argv)

    if not args.input.is_file():
        sys.exit(f"Input video not found: {args.input}")
    if args.frames < 2:
        sys.exit("--frames must be at least 2")
    if not (0 < args.quality <= 100):
        sys.exit("--quality must be between 1 and 100")
    for bin_name in ("ffmpeg", "ffprobe"):
        if shutil.which(bin_name) is None:
            sys.exit(f"{bin_name} is not on PATH")

    duration, src_w, src_h, rotation = ffprobe_video(args.input)
    rot = rotation_filter(rotation)
    rot_w, rot_h = rotated_size(src_w, src_h, rotation)
    print(
        f"Source: {args.input}  {src_w}x{src_h}  rotation={rotation:g}°  "
        f"display={rot_w}x{rot_h}  duration={duration:.3f}s"
    )

    print("Reading frames for the spin estimate…")
    times, gray = load_analysis(args.input, rot, ANALYSIS_FPS, ANALYSIS_WIDTH)
    # Shifts on the car band, not the sky.
    y0, y1 = int(gray.shape[1] * 0.30), int(gray.shape[1] * 0.85)
    x0, x1 = int(gray.shape[2] * 0.05), int(gray.shape[2] * 0.95)
    dx, dy = phase_shifts(gray[:, y0:y1, x0:x1])

    if args.start is None and args.end is None:
        start, end, how, start_i, end_i = detect_loop(times, gray, duration)
        print(f"Loop auto-detect: {start:.3f}s → {end:.3f}s ({how})")
    elif args.start is None or args.end is None:
        sys.exit("Pass both --start and --end, or neither to auto-detect.")
    else:
        start, end = float(args.start), float(args.end)
        how = "provided on the command line"
        start_i = int(np.argmin(np.abs(times - start)))
        end_i = int(np.argmin(np.abs(times - end)))
        print(f"Loop: {start:.3f}s → {end:.3f}s ({how})")

    if start < 0 or end > duration + 0.15 or end <= start:
        sys.exit(f"Invalid loop segment {start}–{end} for a {duration:.3f}s video")
    if end_i <= start_i:
        end_i = min(len(times) - 1, start_i + args.frames)

    indexes, sampling, sharp = plan_frames(times, gray, dx, dy, start_i, end_i, args.frames)
    step_ncc, end_ncc = closure_scores(gray, indexes[0], indexes)
    print(f"Sampling: {sampling}  ({args.frames} frames)")
    print(
        f"Loop step check: similarity to the next frame {step_ncc:.2f}, "
        f"similarity across the close {end_ncc:.2f} (closer numbers mean a smaller jump)"
    )

    jx, jy = jitter_at(dx, dy, indexes)
    # Analysis pixels → full-frame pixels. Cap the slide at the crop margin.
    scale_x = rot_w / float(x1 - x0)
    scale_y = rot_h / float(y1 - y0)
    margin = 0.03
    max_x = rot_w * margin * 0.9
    max_y = rot_h * margin * 0.9
    shift_x = np.clip(jx * scale_x, -max_x, max_x)
    shift_y = np.clip(jy * scale_y, -max_y, max_y)
    print(
        f"Stabilization: horizontal ±{float(np.max(np.abs(shift_x))):.1f}px, "
        f"vertical ±{float(np.max(np.abs(shift_y))):.1f}px (margin {margin:.0%})"
    )

    desk_w = even(min(args.width, rot_w))
    mobile_w = even(min(args.mobile_width, desk_w))
    if args.width > rot_w:
        print(f"Note: --width {args.width} is larger than the source ({rot_w}); not upscaling.")
    print(f"Sizes: desktop {desk_w}px, mobile {mobile_w}px, quality {args.quality}")

    out = args.output
    frames_root = out / "frames"
    if frames_root.exists():
        shutil.rmtree(frames_root)
    desk_dir = frames_root / str(desk_w)
    mobile_dir = frames_root / str(mobile_w)
    desk_dir.mkdir(parents=True, exist_ok=True)
    if mobile_w != desk_w:
        mobile_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="visor360-frame-") as tmp:
        tmp = Path(tmp)
        png = tmp / "frame.png"
        desk_h = mobile_h = None
        for i, idx in enumerate(indexes):
            t = float(times[idx])
            crop = crop_box(rot_w, rot_h, float(shift_x[i]), float(shift_y[i]), margin)
            extract_png(args.input, t, png, rot, desk_w, crop)
            masked = 0
            if args.mask_plates:
                rgb = load_rgb(png)
                if mask_plate(rgb):
                    save_rgb(png, rgb)
                    masked = 1
            desk_path = desk_dir / f"{i:03d}.webp"
            encode_webp(png, desk_path, args.quality)
            if desk_h is None:
                _, desk_h = image_size(desk_path)
            if mobile_w != desk_w:
                mobile_path = mobile_dir / f"{i:03d}.webp"
                encode_webp(png, mobile_path, args.quality, width=mobile_w)
                if mobile_h is None:
                    _, mobile_h = image_size(mobile_path)
            else:
                mobile_h = desk_h
            print(f"  frame {i + 1:>3}/{args.frames}  t={t:6.3f}s  mask={masked}")

    sizes = []
    for width, height, folder in (
        (desk_w, desk_h, desk_dir),
        (mobile_w, mobile_h, mobile_dir),
    ):
        if any(entry["width"] == width for entry in sizes):
            continue
        sizes.append(
            {
                "width": width,
                "height": height,
                "dir": f"frames/{width}",
                "pattern": f"frames/{width}/{{index:03d}}.webp",
                "bytes": dir_bytes(folder),
            }
        )

    manifest = {
        "id": out.name,
        "count": args.frames,
        "start": round(float(times[indexes[0]]), 3),
        "end": round(float(end), 3),
        "loop": how,
        "sampling": sampling,
        "sizes": sizes,
        "filePattern": "frames/{width}/{index:03d}.webp",
        "maskPlates": bool(args.mask_plates),
    }
    manifest_path = out / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {manifest_path}")
    for entry in sizes:
        mb = entry["bytes"] / (1024 * 1024)
        print(f"  {entry['width']}x{entry['height']}: {args.frames} frames, {mb:.2f} MB")


if __name__ == "__main__":
    main()
