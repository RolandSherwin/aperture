# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Gates a rendered Aperture video on its format, loudness and motion.

Format: 1920x1080, 60 fps, h264, yuv420p, aac 48000 Hz, 4-30 s long.
Loudness: integrated -15..-13 LUFS, true peak <= -1.5 dBFS (EBU R128).
--quiet: a cut whose only sound is sparse foley clicks over real silence (no music bed) cannot
reach -14 LUFS without being loud, so it is gated as quiet instead: some sound (integrated above
-70 LUFS), integrated <= -20 LUFS and true peak <= -6 dBFS.
--no-audio: a clip with no audio stream (a silent replay capture) skips the audio format and
loudness gates. A clip that has audio is still gated on it; every motion gate always runs.
Motion: the mean luma difference between consecutive frames over the window's centre
(crop=1400:800:260:140). A camera jump or full-screen relayout shows as one huge difference; a
one-frame flicker (a frame that differs from both neighbours, which match each other) shows as two
back-to-back spikes with calm frames either side.

Exit codes: 0 every gate passed, 1 a gate failed, 2 the file could not be probed.
"""

import argparse
import json
import re
import subprocess
import sys

CROP = "crop=1400:800:260:140"
MAX_DIFF = 18.0
MAX_FLICKERS = 8
# A frame-to-frame change counts as a flicker spike only when it is visible (FLICKER_MIN luma
# levels) and towers over the calm around it (FLICKER_RATIO times the neighbouring differences).
FLICKER_MIN = 1.5
FLICKER_RATIO = 4.0
CALM_FLOOR = 0.25


def run(argv):
    done = subprocess.run(argv, capture_output=True, text=True)
    if done.returncode != 0:
        raise RuntimeError(f"{argv[0]} failed: {done.stderr.strip()[-600:]}")
    return done


MIN_SECONDS = 4.0
MAX_SECONDS = 30.0


def probe(path, allow_silent):
    info = json.loads(
        run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path]).stdout
    )
    video = next((s for s in info["streams"] if s["codec_type"] == "video"), None)
    audio = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
    duration = float(info["format"]["duration"])
    failures = []
    if not video:
        failures.append("no video stream")
    else:
        num, den = (int(v) for v in video["avg_frame_rate"].split("/"))
        fps = num / den if den else 0.0
        for label, ok in [
            (f"size {video['width']}x{video['height']} (want 1920x1080)",
             (video["width"], video["height"]) == (1920, 1080)),
            (f"frame rate {fps:.3f} (want 60)", abs(fps - 60) < 0.01),
            (f"video codec {video['codec_name']} (want h264)", video["codec_name"] == "h264"),
            (f"pixel format {video.get('pix_fmt')} (want yuv420p)", video.get("pix_fmt") == "yuv420p"),
        ]:
            if not ok:
                failures.append(label)
    if not audio:
        if not allow_silent:
            failures.append("no audio stream (pass --no-audio for a silent clip)")
    else:
        if audio["codec_name"] != "aac":
            failures.append(f"audio codec {audio['codec_name']} (want aac)")
        if audio.get("sample_rate") != "48000":
            failures.append(f"audio rate {audio.get('sample_rate')} Hz (want 48000)")
    if not MIN_SECONDS <= duration <= MAX_SECONDS:
        failures.append(f"duration {duration:.2f}s (want {MIN_SECONDS:g}-{MAX_SECONDS:g} s)")
    print(f"format: {duration:.2f}s", "ok" if not failures else "; ".join(failures))
    return failures, bool(audio)


def loudness(path, quiet=False):
    stderr = run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-map", "0:a:0",
         "-af", "ebur128=peak=true", "-f", "null", "-"]
    ).stderr
    summary = stderr[stderr.rfind("Summary:"):]
    integrated = float(re.search(r"I:\s+(-?[\d.]+) LUFS", summary).group(1))
    peak = re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", summary).group(1)
    true_peak = float("-inf") if peak == "-inf" else float(peak)
    failures = []
    if quiet:
        if not -70.0 < integrated <= -20.0:
            failures.append(f"loudness {integrated} LUFS (want -70..-20 for a quiet foley cut)")
        if true_peak > -6.0:
            failures.append(f"true peak {true_peak} dBFS (want <= -6 for a quiet foley cut)")
    else:
        if not -15.0 <= integrated <= -13.0:
            failures.append(f"loudness {integrated} LUFS (want -15..-13)")
        if true_peak > -1.5:
            failures.append(f"true peak {true_peak} dBFS (want <= -1.5)")
    print(f"loudness: {integrated} LUFS, true peak {true_peak} dBFS",
          "ok" if not failures else "; ".join(failures))
    return failures


def frame_diffs(path):
    """Mean luma difference from each frame to the next, in decode order (frame 1 onward)."""
    stdout = run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-map", "0:v:0", "-vf",
         f"{CROP},tblend=all_mode=difference,signalstats,"
         "metadata=print:key=lavfi.signalstats.YAVG:file=-",
         "-f", "null", "-"]
    ).stdout
    return [float(v) for v in re.findall(r"lavfi\.signalstats\.YAVG=([\d.]+(?:e[-+]?\d+)?)", stdout)]


def isolated_flickers(diffs):
    """Frames i where diffs i and i+1 both spike over calm neighbours: A -> B -> A."""
    found = []
    for i in range(len(diffs) - 1):
        a, b = diffs[i], diffs[i + 1]
        calm = max(diffs[i - 1] if i > 0 else 0.0,
                   diffs[i + 2] if i + 2 < len(diffs) else 0.0,
                   CALM_FLOOR)
        if min(a, b) >= FLICKER_MIN and min(a, b) >= FLICKER_RATIO * calm:
            found.append(i + 1)
    return found


def motion(path, fps):
    diffs = frame_diffs(path)
    if not diffs:
        raise RuntimeError("ffmpeg printed no per-frame differences")
    flickers = isolated_flickers(diffs)
    max_diff = max(diffs)
    print(f"motion: {len(diffs)} frame steps, max_diff {max_diff:.2f}, "
          f"isolated_1frame_flickers {len(flickers)}")
    print("top 5 spikes:")
    # diffs[i] is the change from frame i to frame i+1.
    for i in sorted(range(len(diffs)), key=lambda i: diffs[i], reverse=True)[:5]:
        print(f"  frame {i + 1:5d}  t={(i + 1) / fps:6.2f}s  diff {diffs[i]:.2f}")
    if flickers:
        print("flickers at: " + ", ".join(f"{f / fps:.2f}s" for f in flickers[:20]))
    failures = []
    if max_diff > MAX_DIFF:
        failures.append(f"max_diff {max_diff:.2f} > {MAX_DIFF}")
    if len(flickers) > MAX_FLICKERS:
        failures.append(f"{len(flickers)} isolated 1-frame flickers > {MAX_FLICKERS}")
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("mp4", help="the rendered video")
    parser.add_argument("--no-audio", action="store_true",
                        help="accept a clip with no audio stream and skip its loudness gates")
    parser.add_argument("--quiet", action="store_true",
                        help="gate the audio as a quiet foley-only cut instead of the -14 LUFS target")
    options = parser.parse_args()
    path = options.mp4
    try:
        failures, has_audio = probe(path, options.no_audio)
        if has_audio:
            failures += loudness(path, options.quiet)
        failures += motion(path, 60)
    except (RuntimeError, KeyError, ValueError, AttributeError) as error:
        print(f"verify-motion: could not check {path}: {error}", file=sys.stderr)
        return 2
    if failures:
        print("FAIL: " + "; ".join(failures))
        return 1
    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
