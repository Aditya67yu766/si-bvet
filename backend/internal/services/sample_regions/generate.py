"""Regenerate the bundled region snapshot: python generate.py [path/to/wilayah.sql]."""

import gzip
from pathlib import Path
import re
import sys
from urllib.request import urlopen

REVISION = "9234574b241218d2f6063bfa3893da9e5239d8d3"
URL = f"https://raw.githubusercontent.com/cahyadsn/wilayah/{REVISION}/db/wilayah.sql"


def main():
    if len(sys.argv) > 1:
        sql = Path(sys.argv[1]).read_text(encoding="utf-8-sig")
    else:
        with urlopen(URL, timeout=60) as source:
            sql = source.read().decode("utf-8-sig")
    pattern = r"\('([0-9]+(?:\.[0-9]+){0,3})','((?:[^']|'')*)'\)[,;]"
    regions = {}
    for line in sql.splitlines():
        if line.startswith("('"):
            code, name = re.fullmatch(pattern, line).groups()
            name = name.replace("''", "'").strip()
            if code.count(".") == 1 and name.startswith("Kabupaten ") and not name.startswith("Kabupaten Administrasi "):
                name = name.removeprefix("Kabupaten ")
            assert code not in regions and name and not any(c in name for c in "\t|*?~")
            regions[code] = name
    assert len(regions) == 91599, "Incomplete region snapshot"
    assert all("." not in code or code.rpartition(".")[0] in regions for code in regions)
    data = "".join(f"{code}\t{regions[code]}\n" for code in sorted(regions)).encode("utf-8")
    Path(__file__).with_name("regions.tsv.gz").write_bytes(gzip.compress(data, mtime=0))


if __name__ == "__main__":
    main()
