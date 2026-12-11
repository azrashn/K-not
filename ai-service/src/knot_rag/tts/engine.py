"""Which engine reads which voice: ``ahenk-cep`` goes to Ahenk, every other voice name is a Piper voice."""

from __future__ import annotations

from knot_rag.tts.ahenk_voice import AhenkSynthesizer, ahenk_files_present, ahenk_installed, is_ahenk
from knot_rag.tts.piper_voice import PiperSynthesizer, piper_installed, voice_files_present
from knot_rag.tts.settings import TtsSettings


class RoutingSynthesizer:
    def __init__(self, settings: TtsSettings) -> None:
        self.piper = PiperSynthesizer(settings)
        self.ahenk = AhenkSynthesizer(settings)

    def synthesize(self, text: str, voice: str) -> tuple[bytes, int]:
        return (self.ahenk if is_ahenk(voice) else self.piper).synthesize(text, voice)


def engine_installed(voice: str) -> bool:
    return ahenk_installed() if is_ahenk(voice) else piper_installed()


def voice_ready(settings: TtsSettings, voice: str) -> bool:
    return ahenk_files_present(settings) if is_ahenk(voice) else voice_files_present(settings, voice)
