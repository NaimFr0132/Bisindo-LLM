"""
Buat owner pertama ISYARA. Sengaja hanya lewat baris perintah di server, bukan dari web.

    py -3.11 backend/admin_cli.py create-owner
"""
from __future__ import annotations

import getpass
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from services import admin  # noqa: E402


def main(argv: list[str]) -> int:
    if argv != ["create-owner"]:
        print(__doc__)
        return 2
    username = input("Username owner (huruf kecil/angka/_): ").strip()
    password = getpass.getpass("Kata sandi: ")
    if password != getpass.getpass("Ulangi kata sandi: "):
        print("Kata sandi tidak sama.")
        return 1
    try:
        admin.create_owner(username, password)
    except admin.AdminError as exc:
        print(f"Gagal: {exc}")
        return 1
    print(f"Owner '{username}' dibuat. Masuk lewat http://<server>/superadmin")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
