"""Расшифровка локальной записи. Сетевой доступ к моделям отключён."""
import argparse
import os
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("recording", type=Path)
parser.add_argument("--model", default="small", help="Имя модели в кэше или путь к каталогу")
parser.add_argument("--language", default="ru")
args = parser.parse_args()
if not args.recording.is_file():
    parser.error("Запись не найдена")
from faster_whisper import WhisperModel

model = WhisperModel(args.model, device="cpu", compute_type="int8", local_files_only=True)
segments, _ = model.transcribe(str(args.recording), language=args.language, vad_filter=True)
out = args.recording.with_suffix(".txt")
with out.open("x", encoding="utf-8") as f:
    for segment in segments:
        minutes, seconds = divmod(int(segment.start), 60)
        f.write(f"[{minutes:02}:{seconds:02}] {segment.text.strip()}\n")
print(out)
