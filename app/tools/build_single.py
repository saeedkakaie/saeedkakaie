"""ساخت نسخه تک‌فایلی برنامه: همه اسکریپت‌ها، استایل‌ها و تصویرها داخل یک فایل HTML.

    python app/tools/build_single.py [خروجی.html]

نسخه تک‌فایلی را می‌توان مستقیم (حتی از داخل zip یا پیوست ایمیل) باز کرد؛
داده‌ها مثل نسخه عادی در مرورگر همان رایانه ذخیره می‌شوند.
"""
import base64
import mimetypes
import re
import sys
from pathlib import Path

APP = Path(__file__).resolve().parent.parent


def data_uri(rel: str) -> str:
    p = APP / rel
    mime = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
    return f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode("ascii")


def inline_assets(text: str) -> str:
    # ارجاع به تصویرهای assets/img داخل HTML و اسکریپت‌ها
    return re.sub(r"assets/img/[\w.\-]+\.(?:png|jpe?g|svg|gif|webp)", lambda m: data_uri(m.group(0)), text)


def build(out: Path) -> Path:
    html = (APP / "index.html").read_text(encoding="utf-8")

    def css(m: re.Match) -> str:
        return "<style>\n" + inline_assets((APP / m.group(1)).read_text(encoding="utf-8")) + "\n</style>"

    def js(m: re.Match) -> str:
        code = inline_assets((APP / m.group(1)).read_text(encoding="utf-8"))
        return "<script>\n" + code.replace("</script", "<\\/script") + "\n</script>"

    html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', css, html)
    html = re.sub(r'<script src="([^"]+)"></script>', js, html)
    html = re.sub(r'<link rel="icon" type="image/png" href="([^"]+)">', lambda m: f'<link rel="icon" type="image/png" href="{data_uri(m.group(1))}">', html)
    html = inline_assets(html)
    left = re.findall(r'(?:src|href)="(?!data:|#|https?:)([^"]+)"', html)
    if left:
        raise SystemExit("unresolved references: " + ", ".join(left[:5]))
    out.write_text(html, encoding="utf-8")
    return out


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else APP.parent / "dist" / "IBP.html"
    target.parent.mkdir(parents=True, exist_ok=True)
    p = build(target)
    print(f"{p}  {p.stat().st_size / 1e6:.1f} MB")
