"""Download *listed* MoneyPuck season archives, with attribution and no scraping.

Data source: https://moneypuck.com/data.htm (noncommercial use with attribution).
Seasons are named by their START year (2023 means 2023-24).
"""

import argparse
from pathlib import Path
import urllib.error
import urllib.request
import zipfile

SOURCE = "https://peter-tanner.com/moneypuck/downloads/shots_{season}.zip"
DEFAULT_DATA_DIR = Path("data/raw")


def download_season(season: int, destination: Path) -> Path:
    if not 2007 <= season <= 2025:
        raise ValueError("Please choose a completed season from 2007 through 2025.")
    destination.mkdir(parents=True, exist_ok=True)
    output = destination / f"shots_{season}.zip"
    if output.exists():
        if zipfile.is_zipfile(output):
            print(f"Already downloaded: {output}")
            return output
        raise ValueError(f"Existing file is not a valid ZIP: {output}")

    url = SOURCE.format(season=season)
    temporary = output.with_suffix(".zip.part")
    print(f"Downloading listed MoneyPuck archive: {url}")
    try:
        with urllib.request.urlopen(url, timeout=90) as response, temporary.open("wb") as file:
            while block := response.read(1024 * 1024):
                file.write(block)
        if not zipfile.is_zipfile(temporary):
            raise ValueError("Downloaded content was not a ZIP archive")
        temporary.replace(output)
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        temporary.unlink(missing_ok=True)
        raise RuntimeError(
            f"Couldn't download {url}. Open https://moneypuck.com/data.htm, "
            f"download the {season}-{str(season+1)[-2:]} shot ZIP manually, "
            f"and save it as {output}. Details: {exc}"
        ) from exc
    print(f"Saved: {output}")
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description="Download listed MoneyPuck shot ZIPs")
    parser.add_argument("--seasons", type=int, nargs="+", default=[2023, 2024, 2025])
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    args = parser.parse_args()
    for year in args.seasons:
        download_season(year, args.data_dir)


if __name__ == "__main__":
    main()
