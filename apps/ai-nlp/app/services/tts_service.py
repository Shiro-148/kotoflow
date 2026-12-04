"""Edge-TTS + FFmpeg audio synthesizer with exact sentence-level timestamps."""
from __future__ import annotations

import asyncio
import base64
import os
import shutil
import subprocess
import tempfile
from typing import Any

import edge_tts

DEFAULT_VOICE = "ja-JP-NanamiNeural"
DEFAULT_GAP_MS = 350
TARGET_SAMPLE_RATE = 24000
TARGET_BITRATE = "48k"


class TtsSynthesisError(Exception):
    """Raised when TTS synthesis or audio stitching fails."""

    def __init__(self, detail: str, status_code: int = 503) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class TtsService:
    """Synthesizes Japanese speech using Microsoft Edge TTS and stitches clips via FFmpeg."""

    def __init__(self, max_concurrency: int = 3, clip_timeout_s: float = 25.0) -> None:
        self._max_concurrency = max_concurrency
        self._clip_timeout_s = clip_timeout_s

    @staticmethod
    def is_ffmpeg_available() -> bool:
        return bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))

    @staticmethod
    def _ensure_ffmpeg() -> tuple[str, str]:
        ffmpeg_bin = shutil.which("ffmpeg")
        ffprobe_bin = shutil.which("ffprobe")
        if not ffmpeg_bin or not ffprobe_bin:
            raise TtsSynthesisError(
                "FFmpeg/FFprobe is not installed or not available on PATH.",
                status_code=503,
            )
        return ffmpeg_bin, ffprobe_bin

    @staticmethod
    def _probe_duration_ms(ffprobe_bin: str, file_path: str) -> int:
        try:
            out = subprocess.check_output(
                [
                    ffprobe_bin,
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                    file_path,
                ],
                text=True,
                stderr=subprocess.PIPE,
                timeout=15,
            ).strip()
            duration_sec = float(out)
            if duration_sec <= 0:
                raise ValueError(f"Non-positive duration: {duration_sec}")
            return max(1, round(duration_sec * 1000))
        except Exception as exc:
            raise TtsSynthesisError(
                f"Failed to probe audio duration with ffprobe: {exc}",
                status_code=500,
            ) from exc

    async def _synthesize_clip(self, text: str, voice: str, output_path: str) -> None:
        last_error: Exception | None = None
        for attempt in range(2):
            try:
                communicator = edge_tts.Communicate(text=text, voice=voice)
                await asyncio.wait_for(
                    communicator.save(output_path),
                    timeout=self._clip_timeout_s,
                )
                if not os.path.exists(output_path) or os.path.getsize(output_path) == 0:
                    raise RuntimeError("Edge-TTS produced an empty audio file.")
                return
            except Exception as exc:
                last_error = exc
                if attempt == 0:
                    await asyncio.sleep(0.5)

        raise TtsSynthesisError(
            f"Edge-TTS synthesis failed (network unreachable, timeout, or invalid voice '{voice}'): {last_error}",
            status_code=503,
        ) from last_error

    @staticmethod
    def _stitch_clips(
        ffmpeg_bin: str,
        clip_paths: list[str],
        gap_ms: int,
        output_path: str,
    ) -> None:
        cmd: list[str] = [ffmpeg_bin, "-y", "-v", "error"]
        for path in clip_paths:
            cmd.extend(["-i", path])

        filter_chains: list[str] = []
        concat_inputs: list[str] = []

        for idx in range(len(clip_paths)):
            filter_chains.append(
                f"[{idx}:a]aresample={TARGET_SAMPLE_RATE},aformat=channel_layouts=mono[a{idx}]"
            )
            concat_inputs.append(f"[a{idx}]")
            if idx < len(clip_paths) - 1 and gap_ms > 0:
                filter_chains.append(
                    f"anullsrc=r={TARGET_SAMPLE_RATE}:cl=mono,atrim=duration={gap_ms / 1000:.3f}[g{idx}]"
                )
                concat_inputs.append(f"[g{idx}]")

        n_segments = len(concat_inputs)
        filter_complex = ";".join(
            filter_chains + [f"{''.join(concat_inputs)}concat=n={n_segments}:v=0:a=1[aout]"]
        )

        cmd.extend(
            [
                "-filter_complex",
                filter_complex,
                "-map",
                "[aout]",
                "-c:a",
                "libmp3lame",
                "-ar",
                str(TARGET_SAMPLE_RATE),
                "-ac",
                "1",
                "-b:a",
                TARGET_BITRATE,
                output_path,
            ]
        )

        try:
            subprocess.run(
                cmd,
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=60,
            )
        except subprocess.CalledProcessError as exc:
            raise TtsSynthesisError(
                f"FFmpeg audio stitching failed: {exc.stderr.strip() or exc}",
                status_code=500,
            ) from exc
        except Exception as exc:
            raise TtsSynthesisError(
                f"FFmpeg audio stitching failed: {exc}",
                status_code=500,
            ) from exc

    async def synthesize_single(
        self,
        text: str,
        voice: str = DEFAULT_VOICE,
    ) -> dict[str, Any]:
        """Synthesize a single Japanese text snippet into MP3 bytes (base64) + duration_ms."""
        cleaned = text.strip()
        if not cleaned:
            raise TtsSynthesisError("text must be a non-empty string.", status_code=422)

        _, ffprobe_bin = self._ensure_ffmpeg()

        with tempfile.TemporaryDirectory(prefix="kotoflow_tts_single_") as tmpdir:
            clip_path = os.path.join(tmpdir, "clip.mp3")
            await self._synthesize_clip(cleaned, voice, clip_path)
            duration_ms = await asyncio.to_thread(self._probe_duration_ms, ffprobe_bin, clip_path)
            with open(clip_path, "rb") as fh:
                audio_bytes = fh.read()

        return {
            "audio_bytes_base64": base64.b64encode(audio_bytes).decode("ascii"),
            "duration_ms": duration_ms,
        }

    async def synthesize_article(
        self,
        sentences: list[str],
        voice: str = DEFAULT_VOICE,
        gap_ms: int = DEFAULT_GAP_MS,
    ) -> dict[str, Any]:
        """Synthesize each sentence, stitch with silence gaps, and return MP3 + exact timestamps."""
        cleaned_sentences = [s.strip() for s in sentences]
        if not cleaned_sentences or any(not s for s in cleaned_sentences):
            raise TtsSynthesisError(
                "sentences must be a non-empty list of non-empty strings.",
                status_code=422,
            )
        if gap_ms < 0:
            raise TtsSynthesisError("gap_ms must be non-negative.", status_code=422)

        ffmpeg_bin, ffprobe_bin = self._ensure_ffmpeg()
        semaphore = asyncio.Semaphore(self._max_concurrency)

        with tempfile.TemporaryDirectory(prefix="kotoflow_tts_article_") as tmpdir:
            clip_paths = [os.path.join(tmpdir, f"sent_{idx:03d}.mp3") for idx in range(len(cleaned_sentences))]

            async def _worker(sentence_text: str, path: str) -> None:
                async with semaphore:
                    await self._synthesize_clip(sentence_text, voice, path)

            await asyncio.gather(
                *(_worker(sent, path) for sent, path in zip(cleaned_sentences, clip_paths))
            )

            durations_ms: list[int] = []
            for path in clip_paths:
                dur_ms = await asyncio.to_thread(self._probe_duration_ms, ffprobe_bin, path)
                durations_ms.append(dur_ms)

            timestamps: list[dict[str, int]] = []
            cursor_ms = 0
            for idx, dur_ms in enumerate(durations_ms):
                start_ms = cursor_ms
                end_ms = start_ms + dur_ms
                timestamps.append(
                    {
                        "index": idx,
                        "start_ms": start_ms,
                        "end_ms": end_ms,
                    }
                )
                cursor_ms = end_ms + (gap_ms if idx < len(durations_ms) - 1 else 0)

            if len(clip_paths) == 1:
                final_path = clip_paths[0]
                total_duration_ms = durations_ms[0]
            else:
                final_path = os.path.join(tmpdir, "article.mp3")
                await asyncio.to_thread(self._stitch_clips, ffmpeg_bin, clip_paths, gap_ms, final_path)
                probed_total = await asyncio.to_thread(self._probe_duration_ms, ffprobe_bin, final_path)
                total_duration_ms = max(probed_total, timestamps[-1]["end_ms"])

            with open(final_path, "rb") as fh:
                audio_bytes = fh.read()

        return {
            "audio_bytes_base64": base64.b64encode(audio_bytes).decode("ascii"),
            "total_duration_ms": total_duration_ms,
            "timestamps": timestamps,
        }
