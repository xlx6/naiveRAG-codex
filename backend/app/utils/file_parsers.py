from pathlib import Path

from pypdf import PdfReader

SUPPORTED_EXTS = {".md", ".txt", ".pdf"}


def parse_text_file(path: Path) -> list[tuple[int | None, str]]:
    return [(None, path.read_text(encoding="utf-8", errors="ignore"))]


def parse_pdf_file(path: Path) -> list[tuple[int | None, str]]:
    reader = PdfReader(str(path))
    pages: list[tuple[int | None, str]] = []
    for idx, page in enumerate(reader.pages, start=1):
        pages.append((idx, page.extract_text() or ""))
    return pages


def parse_file(path: Path) -> list[tuple[int | None, str]]:
    ext = path.suffix.lower()
    if ext == ".pdf":
        return parse_pdf_file(path)
    if ext in {".md", ".txt"}:
        return parse_text_file(path)
    raise ValueError(f"unsupported file type: {ext}")
