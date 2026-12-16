#!/usr/bin/env sh
# سرور مرکزی IBP: برنامه، کاربران و پایگاه داده مشترک روی درگاه 8765 برای همه رایانه‌های شبکه
# امنیت (اختیاری، توصیه‌شده): گواهی HTTPS و فهرست نشانی‌های مجاز، با متغیر محیطی یا پارامتر:
#   IBP_TLS_CERT=server.crt IBP_TLS_KEY=server.key IBP_ALLOW_IPS="192.168.1.0/24" ./start_server.sh
#   ./start_server.sh --cert server.crt --key server.key --allow "192.168.1.0/24"
cd "$(dirname "$0")"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
exec .venv/bin/python run.py --server --host 0.0.0.0 --port 8765 "$@"
