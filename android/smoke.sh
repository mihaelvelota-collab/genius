#!/usr/bin/env bash
# Ставит APK на эмулятор, запускает и проверяет, что открылся сайт. Снимок экрана печатается в журнал.
set -e
adb install Genius.apk
adb logcat -c
adb shell am start -W -n app.netlify.genius/app.genius.MainActivity
for i in $(seq 1 20); do adb logcat -d -s Genius | grep -q "page https://.*Genius" && break; sleep 3; done
sleep 6
adb exec-out screencap -p > shot.png
python3 -m pip install -q pillow --break-system-packages && python3 -c "
from PIL import Image
i=Image.open('shot.png').convert('RGB');i.thumbnail((640,640));i.save('shot.jpg',quality=60)"
echo "SHOT-BEGIN"; base64 -w 200 shot.jpg; echo "SHOT-END"
adb logcat -d -s Genius
if adb logcat -d | grep -A12 "FATAL EXCEPTION"; then exit 1; fi
adb logcat -d -s Genius | grep -qE "page https://(genius-sqrt-chat.netlify.app|mihaelvelota-collab.github.io/genius)/ Genius"
# действия на настоящей системе; включает их только отладочная сборка
adb uninstall app.netlify.genius
gradle --no-daemon -q -p android connectedDebugAndroidTest
