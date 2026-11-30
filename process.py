#!/usr/bin/env python3
"""Extract evenly spaced WebP frames from a walk-around video for the 360 viewer.

Depends only on Python 3 and FFmpeg (called via subprocess).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


# License-plate boxes in the *rotated* 720x1280 frame, tuned for this Fortuner
# video (front early, rear, front late). Edit these if you process another car.
# Times are seconds in the source video. A slightly large box is on purpose:
# it covers handheld shake, at the cost of blurring a bit of bumper.
PLATE_BOXES = [
    # t0, t1, x, y, w, h
    (0.0, 4.5, 120, 700, 560, 300),
    (8.3, 12.5, 0, 680, 720, 250),
    (20.8, 24.0, 250, 920, 470, 360),
]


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
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-show_entries",
        "stream=index,codec_type,width,height",
        "-show_entries",
        "stream_side_data=rotation",
        "-of",
        "json",
        str(path),
    ]
    result = run(cmd, capture=True)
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


def parse_ppm(path):
    """Read a binary P6 PPM into a flat list of 0–255 channel values."""
    with open(path, "rb") as handle:
        magic = handle.readline().strip()
        if magic != b"P6":
            raise RuntimeError(f"Expected P6 PPM, got {magic!r} in {path}")

        def token():
            while True:
                line = handle.readline()
                if not line:
                    raise RuntimeError(f"Truncated PPM header in {path}")
                if line.startswith(b"#"):
                    continue
                return line

        header = token()
        while len(header.split()) < 3:
            header += token()
        parts = header.split()
        width, height, maxval = int(parts[0]), int(parts[1]), int(parts[2])
        data = handle.read()
    if maxval != 255:
        raise RuntimeError(f"Unsupported PPM maxval {maxval}")
    expected = width * height * 3
    if len(data) < expected:
        raise RuntimeError(f"Truncated PPM data in {path}")
    return width, height, data[:expected]


def ncc(a, b):
    n = len(a)
    if n == 0 or n != len(b):
        return 0.0
    mean_a = sum(a) / n
    mean_b = sum(b) / n
    num = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for i in range(n):
        da = a[i] - mean_a
        db = b[i] - mean_b
        num += da * db
        norm_a += da * da
        norm_b += db * db
    denom = math.sqrt(norm_a * norm_b)
    return num / denom if denom else 0.0


def detect_loop(video, duration, rot_filter, start_hint=1.0):
    """Find where the walk-around returns to the starting view.

    Takes a frame near start_hint as the reference, then looks for the best
    match after the opposite side of the car (the similarity dip in the middle).
    The returned end is exclusive: that frame is a duplicate of the start and
    should not be included in the sequence.
    """
    fps = 4
    with tempfile.TemporaryDirectory(prefix="visor360-loop-") as tmp:
        tmp = Path(tmp)
        vf_parts = []
        if rot_filter:
            vf_parts.append(rot_filter)
        vf_parts.append(f"fps={fps}")
        vf_parts.append("scale=90:160")
        vf = ",".join(vf_parts)
        pattern = tmp / "t_%04d.ppm"
        run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-noautorotate",
                "-i",
                str(video),
                "-vf",
                vf,
                "-pix_fmt",
                "rgb24",
                str(pattern),
            ],
            capture=True,
        )
        thumbs = sorted(tmp.glob("t_*.ppm"))
        if len(thumbs) < 8:
            return 0.0, duration, "too few frames; using the whole video"

        pixels = []
        for path in thumbs:
            _, _, data = parse_ppm(path)
            pixels.append(list(data))

        ref_index = min(max(int(round(start_hint * fps)), 0), len(pixels) - 1)
        ref = pixels[ref_index]
        scores = []
        for i, pix in enumerate(pixels):
            t = i / fps
            scores.append((t, ncc(ref, pix)))

        start = ref_index / fps
        search_from = start + max(8.0, 0.35 * (duration - start))
        later = [(t, s) for t, s in scores if t >= search_from]
        if not later:
            return 0.0, duration, "no later frames to compare; using the whole video"

        # The opposite side is the lowest similarity in the middle of the clip.
        mid_lo = start + 0.25 * (duration - start)
        mid_hi = start + 0.75 * (duration - start)
        mid = [(t, s) for t, s in scores if mid_lo <= t <= mid_hi]
        dip_t = min(mid or later, key=lambda item: item[1])[0]
        after_dip = [(t, s) for t, s in later if t >= dip_t]
        pool = after_dip or later
        end, best = max(pool, key=lambda item: item[1])
        if best < 0.15:
            return (
                0.0,
                duration,
                f"best match at {end:.2f}s was weak (ncc={best:.2f}); using the whole video",
            )
        how = (
            f"compared frames after the opposite side to the frame at {start:.2f}s; "
            f"best return at {end:.2f}s (ncc={best:.2f}), used as exclusive end"
        )
        return start, end, how


def boxes_for_time(t):
    boxes = []
    for t0, t1, x, y, w, h in PLATE_BOXES:
        if t0 <= t < t1:
            boxes.append((x, y, w, h))
    return boxes


def clamp_box(box, width, height):
    x, y, w, h = box
    x = max(0, min(x, width - 2))
    y = max(0, min(y, height - 2))
    w = max(2, min(w, width - x))
    h = max(2, min(h, height - y))
    # crop/boxblur need even sizes
    if w % 2:
        w -= 1
    if h % 2:
        h -= 1
    if w < 2 or h < 2:
        return None
    return x, y, w, h


def build_filter(rot_filter, boxes, width, src_w, src_h):
    chain = []
    if rot_filter:
        chain.append(rot_filter)
    if boxes:
        # Apply each box as crop + boxblur + overlay, then scale.
        # Work in a filter_complex graph.
        parts = []
        prefix = ",".join(chain) + "," if chain else ""
        parts.append(f"[0:v]{prefix}split=2[base][tmp0]")
        last_src = "base"
        tmp_i = 0
        for i, raw in enumerate(boxes):
            box = clamp_box(raw, src_w, src_h)
            if box is None:
                continue
            x, y, w, h = box
            parts.append(f"[tmp{tmp_i}]crop={w}:{h}:{x}:{y},boxblur=24:12[b{i}]")
            out = f"o{i}"
            parts.append(f"[{last_src}][b{i}]overlay={x}:{y}[{out}]")
            last_src = out
            tmp_i += 1
        parts.append(f"[{last_src}]scale={width}:-2")
        return "complex", ";".join(parts)
    chain.append(f"scale={width}:-2")
    return "simple", ",".join(chain)


def extract_png(video, t, dest, rot_filter, boxes, src_w, src_h, width):
    kind, vf = build_filter(rot_filter, boxes, width, src_w, src_h)
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-noautorotate",
        "-ss",
        f"{t:.4f}",
        "-i",
        str(video),
        "-frames:v",
        "1",
    ]
    if kind == "complex":
        cmd += ["-filter_complex", vf]
    else:
        cmd += ["-vf", vf]
    cmd += ["-update", "1", str(dest)]
    run(cmd, capture=True)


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
    cmd += [
        "-quality",
        str(quality),
        "-compression_level",
        "4",
        str(dest),
    ]
    run(cmd, capture=True)


def image_size(path):
    # webp/png: ask ffprobe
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


def timestamps(start, end, count):
    # Inclusive start, exclusive end, so the last frame is not a duplicate of the first.
    span = end - start
    if span <= 0:
        raise ValueError("end must be greater than start")
    return [start + span * i / count for i in range(count)]


def dir_bytes(path):
    return sum(p.stat().st_size for p in Path(path).glob("*") if p.is_file())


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
        "--blur-plates",
        action="store_true",
        help="Blur license plates using the built-in time/box list",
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

    how = None
    start, end = args.start, args.end
    if start is None and end is None:
        start, end, how = detect_loop(args.input, duration, rot)
        print(f"Loop auto-detect: {start:.3f}s → {end:.3f}s ({how})")
    elif start is None or end is None:
        sys.exit("Pass both --start and --end, or neither to auto-detect.")
    else:
        how = "provided on the command line"
        print(f"Loop: {start:.3f}s → {end:.3f}s ({how})")

    if start < 0 or end > duration + 0.05 or end <= start:
        sys.exit(f"Invalid loop segment {start}–{end} for a {duration:.3f}s video")

    desk_w = min(args.width, rot_w)
    mobile_w = min(args.mobile_width, desk_w)
    if args.width > rot_w:
        print(f"Note: --width {args.width} is larger than the source ({rot_w}); not upscaling.")
    print(f"Sizes: desktop {desk_w}px, mobile {mobile_w}px, quality {args.quality}")

    times = timestamps(start, end, args.frames)
    out = args.output
    desk_dir = out / "frames" / str(desk_w)
    mobile_dir = out / "frames" / str(mobile_w)
    desk_dir.mkdir(parents=True, exist_ok=True)
    if mobile_w != desk_w:
        mobile_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="visor360-frame-") as tmp:
        tmp = Path(tmp)
        png = tmp / "frame.png"
        desk_h = mobile_h = None
        for i, t in enumerate(times):
            boxes = boxes_for_time(t) if args.blur_plates else []
            extract_png(args.input, t, png, rot, boxes, rot_w, rot_h, desk_w)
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
            print(f"  frame {i+1:>3}/{args.frames}  t={t:6.3f}s  blur={len(boxes)}")

    sizes = []
    for width, height, folder in (
        (desk_w, desk_h, desk_dir),
        (mobile_w, mobile_h, mobile_dir),
    ):
        entry = {
            "width": width,
            "height": height,
            "dir": f"frames/{width}",
            "pattern": f"frames/{width}/{{index:03d}}.webp",
            "bytes": dir_bytes(folder),
        }
        if entry not in sizes and not any(s["width"] == width for s in sizes):
            sizes.append(entry)
        elif width == desk_w and width == mobile_w:
            pass

    # If both widths are equal we already have one entry; if not, add mobile
    # when it was skipped by the equality check above — handled in the loop.
    if mobile_w != desk_w and not any(s["width"] == mobile_w for s in sizes):
        sizes.append(
            {
                "width": mobile_w,
                "height": mobile_h,
                "dir": f"frames/{mobile_w}",
                "pattern": f"frames/{mobile_w}/{{index:03d}}.webp",
                "bytes": dir_bytes(mobile_dir),
            }
        )

    manifest = {
        "id": out.name,
        "count": args.frames,
        "start": round(start, 3),
        "end": round(end, 3),
        "loop": how,
        "sizes": sizes,
        "filePattern": "frames/{width}/{index:03d}.webp",
        "blurPlates": bool(args.blur_plates),
    }
    manifest_path = out / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {manifest_path}")
    for entry in sizes:
        mb = entry["bytes"] / (1024 * 1024)
        print(f"  {entry['width']}x{entry['height']}: {args.frames} frames, {mb:.2f} MB")


if __name__ == "__main__":
    main()
