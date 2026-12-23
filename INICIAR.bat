@echo off
chcp 65001 >nul
cd /d "%~dp0"
title MelodyPro AI
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e execute este arquivo novamente.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Preparando o MelodyPro AI na primeira execucao...
  call npm.cmd install
  if errorlevel 1 (
    echo Nao foi possivel instalar as dependencias. Verifique sua internet e tente novamente.
    pause
    exit /b 1
  )
)
if not exist .env (
  copy .env.example .env >nul
  echo Foi criado um .env inicial. Abra esse arquivo e preencha as chaves antes de gerar musicas ou receber pagamentos.
)
start "MelodyPro AI - Navegador" http://localhost:3000
call npm.cmd start
pause
