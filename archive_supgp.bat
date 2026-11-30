@echo off
rem ============================================================
rem  archive_supgp.bat -- SupGP history archive only (no slim DB)
rem
rem  Each CelesTrak SupGP file holds only the latest fit per object,
rem  so fetching once a day loses intermediate fits. Run this every
rem  6 hours via Task Scheduler (task name: ATRDC_SupGP_Archive).
rem  Cache younger than 5.5 h is reused (CelesTrak: max once per 2 h
rem  per file); the daily pipeline shares the same cache.
rem
rem  Output: DB\supgp_history.duckdb ; log: DB\supgp_archive.log
rem  Register: schtasks /Create /TN ATRDC_SupGP_Archive /SC HOURLY /MO 6
rem            /ST 02:15 /TR "<path>\archive_supgp.bat" /F
rem  ASCII only in this file (cmd + CP950 safety).
rem ============================================================
setlocal
set PYTHONIOENCODING=utf-8
set APP=%~dp0
set APP=%APP:~0,-1%
for %%I in ("%APP%\..") do set PARENT=%%~fI
set PY=python
if exist "%PARENT%\.venv\Scripts\python.exe" set PY=%PARENT%\.venv\Scripts\python.exe
cd /d "%APP%"
"%PY%" tools\update_satcat.py --supgp-archive-only >> "%APP%\DB\supgp_archive.log" 2>&1
set RC=%errorlevel%
echo exit=%RC% >> "%APP%\DB\supgp_archive.log"
exit /b %RC%
