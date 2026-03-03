import hashlib
from pathlib import Path


def sha256_for_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while True:
            block = file.read(8192)
            if not block:
                break
            digest.update(block)
    return digest.hexdigest()
