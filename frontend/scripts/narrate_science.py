"""Generate offline neural voiceover MP3s for the Science Briefing Film (/briefing)
using Microsoft Edge Neural TTS (edge-tts) and record exact durations in
frontend/src/story/scienceNarration.json.

Run:
  .venv\\Scripts\\python.exe frontend/scripts/narrate_science.py
"""
import asyncio
import json
import struct
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "audio" / "science"
MANIFEST = ROOT / "src" / "story" / "scienceNarration.json"
VOICE = "en-US-AndrewNeural"
RATE = "-4%"

# Exact spoken lines matching ScienceBriefing.tsx data-k keys
LINES = {
    # Beat 1: The scientific problem
    "s1a": "Before you inspect real fire cases, here is the science behind The Third Eye.",
    "s1b": "When NASA wildfire records switch from MODIS Aqua to VIIRS, raw fire rates can drop or flip even when nothing changed on the ground.",
    "s1c": "If an analyst publishes that raw handover, a sensor change becomes a false climate headline.",
    # Beat 2: What we built (Clear-sky denominator & missing-day rule)
    "s2a": "First, we measure fire per one thousand clear, cloud-free land cell-days — never raw hotspot counts.",
    "s2b": "Counting only clear sky keeps cloudy weeks from looking like zero fire.",
    "s2c": "And when a satellite misses days — like eleven missing VIIRS days in California in July twenty twenty-four — we withhold the trend instead of guessing.",
    # Beat 3: The method & originality (Residual AI + Uncertainty Gate)
    "s3a": "Second, our originality is knowing both how to adjust — and when to stay silent.",
    "s3b": "A local Ridge Residual AI maps VIIRS onto the MODIS Aqua scale using only historical twenty sixteen to twenty eighteen overlap.",
    "s3c": "Then an out-of-fold uncertainty gate refuses any directional claim that could still flip inside calibration error.",
    # Beat 4: How we tested it (Public 72-month benchmark + Sealed 2020-2021 holdout)
    "s4a": "Third, we separated training, open testing, and a sealed twenty twenty to twenty twenty-one holdout opened only once.",
    "s4b": "Across seventy-two public months in California and British Columbia, Residual AI issued thirty-eight directional claims with zero wrong directions and withheld thirty-four.",
    "s4c": "On the sealed forty-six-month holdout, it issued twenty-five claims — all twenty-five correct, zero unsupported, and ten point three percent lower rate error.",
    # Beat 5: Global scope & honest limits (62 live cities + Australia Top End)
    "s5a": "Fourth, we never copy one region's calibration factor onto another place.",
    "s5b": "We extracted sixty-two cities from NASA archives in the United States and Morocco — forty-one had enough overlap to calibrate locally, and twenty-one stay raw-only.",
    "s5c": "And in our Northern Australia savanna pilot, only twenty-two of forty-eight months passed coverage — below our preregistered twenty-four-month gate — so its scores remain honestly closed.",
    # Beat 6: Enter Fire Cases & Research Lab
    "s6a": "Now you are ready to test the evidence yourself.",
    "s6b": "Step into Fire Cases to audit real months with Professor Orez, or open the Research Lab to explore live maps and calendars.",
}


def mp3_duration_seconds(path: Path) -> float:
    """Compute exact MP3 duration in seconds by parsing MPEG frame headers (zero external deps)."""
    data = path.read_bytes()
    idx = 0
    # Skip ID3v2 tag if present
    if data[:3] == b"ID3" and len(data) >= 10:
        size = (
            ((data[6] & 0x7F) << 21)
            | ((data[7] & 0x7F) << 14)
            | ((data[8] & 0x7F) << 7)
            | (data[9] & 0x7F)
        )
        idx = 10 + size

    # MPEG1 Layer III bitrates (kbps) and sample rates
    br_v1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
    br_v2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
    sr_map = {
        3: [44100, 48000, 32000],  # MPEG 1
        2: [22050, 24000, 16000],  # MPEG 2
        0: [11025, 12000, 8000],   # MPEG 2.5
    }

    total_sec = 0.0
    n = len(data)
    while idx + 4 <= n:
        if data[idx] == 0xFF and (data[idx + 1] & 0xE0) == 0xE0:
            hdr = struct.unpack(">I", data[idx : idx + 4])[0]
            ver = (hdr >> 19) & 0x3
            layer = (hdr >> 17) & 0x3
            br_idx = (hdr >> 12) & 0xF
            sr_idx = (hdr >> 10) & 0x3
            pad = (hdr >> 9) & 0x1
            if ver in sr_map and layer == 1 and 0 < br_idx < 15 and sr_idx < 3:
                sr = sr_map[ver][sr_idx]
                br = (br_v1[br_idx] if ver == 3 else br_v2[br_idx]) * 1000
                samples = 1152 if ver == 3 else 576
                frame_len = int((samples / 8) * br / sr) + pad
                if frame_len >= 4:
                    total_sec += samples / sr
                    idx += frame_len
                    continue
        idx += 1
    return round(max(1.2, total_sec + 0.18), 3)


async def generate_all(only: set[str] | None = None):
    OUT.mkdir(parents=True, exist_ok=True)
    lengths: dict[str, float] = {}
    if only and MANIFEST.exists():
        lengths = dict(json.loads(MANIFEST.read_text(encoding="utf-8")).get("lines", {}))
    for key, text in LINES.items():
        if only and key not in only:
            continue
        mp3_path = OUT / f"{key}.mp3"
        comm = edge_tts.Communicate(text, voice=VOICE, rate=RATE)
        await comm.save(str(mp3_path))
        dur = mp3_duration_seconds(mp3_path)
        lengths[key] = dur
        print(f"{key:5s} {dur:5.2f}s  {text}")

    MANIFEST.write_text(
        json.dumps(
            {
                "voice": VOICE,
                "rate": RATE,
                "model": "Microsoft Edge Neural TTS (offline pre-rendered MP3)",
                "lines": lengths,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {MANIFEST}")


if __name__ == "__main__":
    # Optional: pass line keys (e.g. s5b s6b) to regenerate only those clips.
    import sys

    asyncio.run(generate_all(set(sys.argv[1:]) or None))
