"""اجرای موتور تحلیل.

  python run.py                         موتور محلی (فقط همین رایانه)
  python run.py --server --host 0.0.0.0 سرور مرکزی: برنامه، کاربران، پایگاه داده مشترک و موتور تحلیل
      --data پوشه داده (پیش‌فرض: پوشه data کنار engine)   --app پوشه برنامه (پیش‌فرض: ../app)
      --cert server.crt --key server.key   اتصال امن HTTPS (برای سرور روی شبکه توصیه می‌شود)
      --allow "10.0.0.0/8,192.168.1.0/24"  فقط این نشانی‌ها/شبکه‌ها (یا متغیر محیطی IBP_ALLOW_IPS)
"""
import argparse
import multiprocessing
import os
from pathlib import Path

import uvicorn

from ibp_engine import __version__
from ibp_engine.app import app

if __name__ == "__main__":
    multiprocessing.freeze_support()  # برای نسخه بسته‌بندی‌شده ویندوز (پردازش موازی پیش‌بینی)
    here = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description="IBP analysis engine / central server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--server", action="store_true", help="central server mode (users, shared database)")
    parser.add_argument("--data", default=os.environ.get("IBP_DATA_DIR", str(here.parent / "data")))
    parser.add_argument("--app", default=str(here.parent / "app"))
    parser.add_argument("--cert", default=os.environ.get("IBP_TLS_CERT"), help="TLS certificate (PEM) for HTTPS")
    parser.add_argument("--key", default=os.environ.get("IBP_TLS_KEY"), help="TLS private key (PEM) for HTTPS")
    parser.add_argument("--allow", default=os.environ.get("IBP_ALLOW_IPS"), help="allowed client IPs/networks, comma separated")
    args = parser.parse_args()
    https = bool(args.cert and args.key)
    if args.server:
        from ibp_engine import server

        store = server.install(app, args.data, args.app, __version__, allow_ips=args.allow, https=https)
        scheme = "https" if https else "http"
        print(f"IBP server: {scheme}://{args.host}:{args.port}/  data: {Path(args.data).resolve()}", flush=True)
        if not https and args.host not in ("127.0.0.1", "localhost", "::1"):
            print("WARNING: serving on the network without HTTPS - passwords travel unencrypted. Use --cert/--key.", flush=True)
        if args.allow:
            print(f"Allowed clients: {args.allow} (and this computer)", flush=True)
        if store.user_count() == 0:
            print(f"First run - setup code for the system administrator: {store.setup_token}", flush=True)
    ssl = {"ssl_certfile": args.cert, "ssl_keyfile": args.key} if https else {}
    uvicorn.run(app, host=args.host, port=args.port, log_level="info", **ssl)
