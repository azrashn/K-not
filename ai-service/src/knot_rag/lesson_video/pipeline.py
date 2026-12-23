"""One video, start to finish. Everything that touches the outside (model, voice, PDF files) comes in
through `Services`, so tests run the whole chain with fakes."""

from __future__ import annotations

import json
import logging
import shutil
import time
from collections import Counter
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Callable

from PIL import Image

from knot_rag.lesson_video import figure as figures
from knot_rag.lesson_video import region
from knot_rag.generation.providers.base import LLMRequest
from knot_rag.lesson_video.captions import vtt
from knot_rag.lesson_video.compose import ComposeError, Narrator, Scene, build_timeline, encode
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.lines import LinesError, PageLines, extract_page_lines
from knot_rag.lesson_video.render import PageView, Renderer, RenderError, including, render_page_png
from knot_rag.lesson_video.script import (FALLBACK_CLOSING, NO_NARRATION_MESSAGE, UNVERIFIED, Beat, ScriptError, ScriptResult,
                                          answer_script, generate_script, pick_voice_language)
from knot_rag.lesson_video.store import JobStore

Progress = Callable[[str, int], None]


@dataclass
class Services:
    complete: Callable[[LLMRequest], str]
    narrator: Narrator
    resolve_pdf: Callable[[dict], Path]           # page ref → PDF on disk (a presentation's converted PDF)
    translate: Callable[[list[dict], str], list[dict]] | None = None
    to_source_language: Callable[[list[str], str], list[str | None]] | None = None
    model_name: str = ""
    reread: region.Reread | None = None           # text inside rectangles of a page; None = Poppler
    figure: Callable[[str, str, str, str, str], "figures.Figure | None"] | None = None   # None = figures.explain


log = logging.getLogger(__name__)


def _text(lang: str, tr: str, en: str) -> str:
    return tr if lang == "tr" else en


def produce(job: dict, settings: LessonVideoSettings, services: Services, store: JobStore, progress: Progress) -> dict:
    req, key = job["request"], job["key"]
    started = time.monotonic()
    work = store.work_dir / job["id"]
    work.mkdir(parents=True, exist_ok=True)
    try:
        progress("script", 1)
        pages: list[tuple[dict, Path, PageLines]] = []
        for ref in req["pages"][: settings.max_pages]:
            try:
                pdf = services.resolve_pdf({**ref, "course_id": req["course_id"]})
                lines = extract_page_lines(pdf, ref["page"], settings.pdftotext)
            except LinesError as exc:
                raise ScriptError("SOURCE_UNREADABLE", str(exc)) from exc
            if lines.lines:
                pages.append((ref, pdf, lines))
        if not pages:
            raise ScriptError("NO_PAGE_TEXT", "no readable text on the pages")

        lang = req["lang"]
        question = req.get("question") or ""
        focus = question or _text(lang, "Bu sayfayı anlat.", "Walk through this page.")
        answer = (req.get("answer_text") or "").strip()
        labelled = [(ref["label"], pl) for ref, _, pl in pages]
        # A graph or drawing the student selected: the video is about that picture, part by part.
        picture = (services.figure or figures.explain)(
            req["figure"], question, answer, lang, "\n".join(line.text for _, _, pl in pages[:1] for line in pl.lines)
        ) if req.get("figure") else None
        if picture:
            said = [say for say, _, _ in picture.beats]
            voice = pick_voice_language(said, lang)
            script = ScriptResult([Beat(say, 0, None, UNVERIFIED) for say in said], FALLBACK_CLOSING[voice], False,
                                  [], [], lang, voice)
        else:
            script = answer_script(answer, labelled, lang, services.to_source_language) if answer else generate_script(
            services.complete, [(ref["label"], pl) for ref, _, pl in pages], focus, lang,
            req.get("answer_text", ""), settings.max_beats, settings.llm_timeout_seconds, services.translate,
            on_stage=lambda stage: progress(stage, 2), to_source_language=services.to_source_language,
        )

        # The region of each sentence on the page that carries it; on a page with a table, none means no scene.
        reread = services.reread or region.poppler_reread(settings.pdftotext)
        beats, chosen = [], []
        for beat in script.beats:
            _, pdf, lines = pages[beat.page_index]
            unframed = region.Choice(region.FULL_PAGE, (), region.NO_CARRYING_REGION)
            found = unframed if beat.support == UNVERIFIED else region.find_region(
                beat.compared or beat.say, lines, beat.line_index, pdf, pages[beat.page_index][0]["page"], reread)
            if found.kind == region.DROP and answer:   # an answer sentence is never cut out of the middle
                beat, found = replace(beat, support=UNVERIFIED), unframed
            if found.kind == region.DROP:
                script.dropped.append({"say": beat.say, "label": beat.support_label, "reason": found.reason, "missing_terms": []})
            else:
                beats.append(beat)
                chosen.append(found)
        script.beats = beats
        if not beats:
            raise ScriptError("NO_GROUNDED_NARRATION", NO_NARRATION_MESSAGE)

        scripted = time.monotonic()
        progress("audio", 3)
        renderer = Renderer(settings.theme)
        images: dict[int, tuple[Image.Image, PageView]] = {}
        for i, (ref, pdf, lines) in enumerate(pages):
            framed = [box for beat, found in zip(script.beats, chosen) if beat.page_index == i for box in found.boxes]
            try:
                png, view = render_page_png(pdf, ref["page"], including(lines, framed), work / f"page{i}.png", settings.pdftoppm)
                images[i] = (Image.open(png).convert("RGB"), view)
            except (RenderError, OSError) as exc:
                raise ComposeError("RENDER_FAILED", str(exc)) from exc
        labels = [ref["label"] for ref, _, _ in pages]
        # Text read from a selected screen area only focuses the narration; the card shows what the student typed.
        title = question.split("\n\nSeçtiğim alandaki ")[0].strip() or labels[0]
        scenes = [Scene("intro", renderer.intro_card(title, labels[1:] if title == labels[0] else labels), None, silent_seconds=settings.intro_seconds)]
        for n, beat in enumerate(script.beats):
            ref, _, lines = pages[beat.page_index]
            line_text = lines.lines[beat.line_index].text if beat.line_index is not None else None
            step = f"{n + 1} / {len(script.beats)}" + (
                _text(lang, " · DOĞRULANMADI", " · UNVERIFIED") if beat.support == UNVERIFIED else "")
            if picture:
                scenes.append(Scene("page", renderer.figure_scene(picture.image, picture.beats[n][1], ref["label"], beat.say, step,
                                                          colour=picture.beats[n][2]),
                                    beat.say, ref["label"], ref["material_id"], ref["page"], None))
                continue
            image, view = images[beat.page_index]
            if not view.aligned:
                chosen[n] = region.Choice(region.FULL_PAGE, (), region.SCALE_MISMATCH)
            scenes.append(Scene("page", renderer.page_scene(image, lines, view, beat.line_index, ref["label"], list(chosen[n].boxes),
                                                    say=beat.say, step=step),
                                beat.say, ref["label"], ref["material_id"], ref["page"], line_text))
        scenes.append(Scene("closing", renderer.closing_card(labels), script.closing, " · ".join(labels)))
        rendered = time.monotonic()
        timeline = build_timeline(scenes, services.narrator, script.voice_lang, renderer, settings.intro_seconds)

        voiced = time.monotonic()
        progress("video", 4)
        out = work / "video.mp4"
        encode(timeline, work / "frames", out, settings)
        log.info("lesson_video.timing script=%.1f pages=%.1f voice=%.1f encode=%.1f video=%.1f",
                 scripted - started, rendered - scripted, voiced - rendered, time.monotonic() - voiced,
                 timeline.duration_ms / 1000)

        chapters = timeline.chapters
        page_chapters = [c for c in chapters if c["kind"] == "page"]
        for chapter, beat, found in zip(page_chapters, script.beats, chosen, strict=True):
            chapter["title"] = beat.say   # the narrated sentence itself, never a heading of its own
            chapter["support_label"], chapter["support_reason"] = beat.support_label, beat.support_reason
            chapter["region"] = found.record()
        meta = {
            "duration_ms": timeline.duration_ms, "beats": len(script.beats), "dropped": len(script.dropped),
            # "dropped" counts failed checks only; sentences left out by length appear only in the reasons
            "dropped_reasons": dict(Counter([d["reason"] for d in script.dropped] + script.length_skipped)),
            "dropped_detail": script.dropped, "lang": script.requested_lang, "voice_lang": script.voice_lang,
            "beat_detail": [
                {"say": b.say, "page": pages[b.page_index][0]["page"], "support": b.support,
                 "line_text": pages[b.page_index][2].lines[b.line_index].text if b.line_index is not None else None,
                 "region": found.record()}
                for b, found in zip(script.beats, chosen, strict=True)],
            "voice": (services.narrator.identity(script.voice_lang) if hasattr(services.narrator, "identity")
                      else {"provider": "piper", "voice": ""}),
            "model": services.model_name, "closing_checked": script.closing_checked, "scenes": len(chapters),
            "elapsed_seconds": round(time.monotonic() - started, 1), "created_at": time.time(),
            "marks": [{"material_id": c["material_id"], "page": c["page"], "start_ms": c["start_ms"]} for c in page_chapters],
            "pages": [{"material_id": r["material_id"], "page": r["page"], "label": r["label"]} for r, _, _ in pages],
        }
        final = store.artifact_dir(key)
        stage_dir = work / "artifact"
        stage_dir.mkdir(exist_ok=True)
        shutil.move(str(out), stage_dir / "video.mp4")
        (stage_dir / "chapters.json").write_text(json.dumps(chapters, ensure_ascii=False), encoding="utf-8")
        (stage_dir / "captions.vtt").write_text(vtt(timeline.cues), encoding="utf-8")
        (stage_dir / "chapters.vtt").write_text(
            vtt([(c["start_ms"], c["end_ms"], f'{c["label"]}') for c in page_chapters]), encoding="utf-8")
        (stage_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        if final.exists():
            shutil.rmtree(final, ignore_errors=True)
        final.parent.mkdir(parents=True, exist_ok=True)
        stage_dir.replace(final)
        return meta
    finally:
        shutil.rmtree(work, ignore_errors=True)
