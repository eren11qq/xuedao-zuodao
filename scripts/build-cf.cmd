@echo off
REM xuedao-zuodao - Cloudflare build script
REM OpenNext does NOT support Next.js Node middleware (src/proxy.ts).
REM Temporarily move it away for the CF build, then always restore it.
REM The Vercel deployment keeps using the middleware as before.
REM NOTE: invoke the OpenNext CLI via node.exe (NOT npx.cmd) - npx.cmd's
REM plain `exit` can terminate this parent batch before the restore runs.
setlocal
cd /d "%~dp0.."

if exist "src\proxy.ts" (
  echo [build-cf] moving proxy.ts away for OpenNext build...
  move /y "src\proxy.ts" "src\proxy.ts.cfbak" >nul
)

node "node_modules\@opennextjs\cloudflare\dist\cli\index.js" build
set "BUILD_EXIT=%errorlevel%"

if exist "src\proxy.ts.cfbak" (
  echo [build-cf] restoring proxy.ts...
  move /y "src\proxy.ts.cfbak" "src\proxy.ts" >nul
)

echo [build-cf] done, exit=%BUILD_EXIT%
exit /b %BUILD_EXIT%
