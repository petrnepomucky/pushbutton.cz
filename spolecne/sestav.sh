#!/bin/sh
# Zkopíruje společný kód do obou webů. Spouštět po každé úpravě ve složce spolecne/.
set -e
cd "$(dirname "$0")"
for d in ../web/public ../ai/public; do cp app.js app.css sablona.js dokumenty.js "$d/"; done
cp index-chat.html ../web/public/index.html
cp index-prac.html ../ai/public/index.html
echo "Hotovo: web/public (pushbutton.cz) a ai/public (ai.pushbutton.cz)"
