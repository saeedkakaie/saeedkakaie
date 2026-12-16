@echo off
chcp 65001 > nul
rem سرور مرکزی IBP: برنامه، کاربران و پایگاه داده مشترک روی درگاه 8765 برای همه رایانه‌های شبکه
rem امنیت (اختیاری، توصیه‌شده): start_server.bat --cert server.crt --key server.key --allow "192.168.1.0/24"
rem یا متغیرهای محیطی IBP_TLS_CERT، IBP_TLS_KEY و IBP_ALLOW_IPS
cd /d "%~dp0"
if not exist .venv (
  python -m venv .venv
)
.venv\Scripts\python -m pip install -q -r requirements.txt
.venv\Scripts\python run.py --server --host 0.0.0.0 --port 8765 %*
