"""Build a public address list from the CFST snapshot, without client credentials."""
import ipaddress
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

BASE = "https://yyyyy114514.github.io/cfst-pages/"
OUTPUT = Path("site")
FIXED = [
    ("104.17.43.89", "美国-洛杉矶", "LAX"),
    ("8.216.44.94", "日本-东京01", "NRT"),
    ("138.2.126.130", "韩国-首尔", "ICN"),
    ("130.94.1.177", "土耳其-伊斯坦布尔01", "IST"),
    ("5.180.32.101", "土耳其-伊斯坦布尔02", "IST"),
    ("203.202.232.154", "土耳其-伊斯坦布尔03", "IST"),
    ("43.167.246.133", "日本-东京02", "NRT"),
]


def read(name):
    with urlopen(BASE + name, timeout=25) as response:
        payload = response.read(2_000_001)
    if len(payload) > 2_000_000:
        raise ValueError("Unexpectedly large response")
    return payload.decode("utf-8-sig")


def ipv4(value):
    try:
        addr = ipaddress.IPv4Address(value)
        if addr.is_global and not addr.is_multicast:
            return str(addr)
    except ValueError:
        return None


def number(value):
    num = float(value)
    if not math.isfinite(num) or num < 0:
        raise ValueError("Invalid measurement")
    return round(num, 2)


def main():
    feed = read("addressesapi_v4.txt")
    pool = set()
    for line in feed.splitlines():
        address, _, port = line.partition("#")[0].strip().partition(":")
        if port == "443" and ipv4(address):
            pool.add(address)
    source = json.loads(read("data.json"))
    measured = {}
    for row in source["latest"]:
        ip = ipv4(row["ip"])
        if ip not in pool or not ip or row["port"] != 443:
            continue
        colo = row["colo"]
        if not (len(colo) == 3 and colo.isascii() and colo.isalpha()):
            continue
        measured[ip] = dict(ip=ip, colo=colo.upper(), region=str(row["region"])[:30],
                            speed=number(row["speed"]), latency=number(row["latency"]),
                            loss=number(row["loss"]), age=number(row["age_min"]))
    if not measured:
        raise ValueError("No valid IPv4 measurements, preserving the last deployment")
    entries = []
    for ip, name, colo in FIXED:
        row = measured.pop(ip, dict(ip=ip, colo=colo, region=name.split("-")[0]))
        entries.append(dict(row, name=name, fixed=True))
    candidates = sorted(measured.values(), key=lambda r: (r["loss"], r["latency"], -r["speed"]))
    for row in candidates:
        entries.append(dict(row, name=f"CF-{row['colo']}-{row['ip']}", fixed=False))
    output = {
        "updated": datetime.fromisoformat(source["updated_at_iso"]).isoformat(),
        "built": datetime.now(timezone.utc).isoformat(),
        "nodes": entries,
        "history": [
            dict(time=datetime.fromisoformat(h["time_iso"]).isoformat(),
                 speed=number(h["best_speed"]), latency=number(h["best_latency"]))
            for h in source.get("history", [])[-72:]
            if h.get("best_speed") is not None and h.get("best_latency") is not None
        ],
    }
    (OUTPUT / "status.json").write_text(json.dumps(output, ensure_ascii=False), "utf-8")
    # Same-origin fallback for browsers without access to raw.githubusercontent.com.
    try:
        url = "https://raw.githubusercontent.com/risingwen/cfst-pages/measurements/latest.json"
        with urlopen(url, timeout=8) as response:
            snapshot = json.loads(response.read(64000))
        if isinstance(snapshot.get("nodes"), dict) and snapshot.get("updated"):
            (OUTPUT / "measurements.json").write_text(json.dumps(snapshot), "utf-8")
    except (OSError, ValueError, AttributeError):
        print("Optional measurements snapshot unavailable")
    # Keep a compact set of fixed addresses plus the best current regional pick.
    favorite = next((row for row in entries[len(FIXED):]
                     if row["colo"] in {"NRT", "KIX", "ICN", "IST", "LAX", "SJC", "SEA", "IAD"}), None)
    shortlist = entries[:len(FIXED)]
    if favorite:
        shortlist.append(favorite)
    # The private EdgeTunnel instance substitutes its own host and ID on delivery.
    # These public placeholders match the EdgeTunnel generator convention.
    template = ("vless://00000000-0000-4000-8000-000000000000@{}:443"
                "?security=tls&type=ws&host=example.com&fp=chrome&sni=example.com"
                "&path=%2F&encryption=none#{}")
    lines = [template.format(row["ip"], quote(row["name"])) for row in shortlist]
    (OUTPUT / "edge.txt").write_text("\n".join(lines) + "\n", "ascii")
    addresses = [f"{row['ip']}:443#{row['name']}" for row in shortlist]
    (OUTPUT / "addressesapi_v4.txt").write_text("\n".join(addresses) + "\n", "utf-8")
    print(f"{len(FIXED)} fixed + {len(candidates)} live IPv4 entries")


if __name__ == "__main__":
    main()
