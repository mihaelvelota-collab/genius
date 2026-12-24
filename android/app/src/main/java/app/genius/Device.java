package app.genius;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.provider.AlarmClock;
import android.provider.Settings;
import android.util.Log;

import java.util.Locale;

/** Действия на устройстве. Список закрытый, каждое запускает кнопка в чате. Возвращает текст для чата. */
final class Device {
    static String run(Activity a, String action, String value) {
        try {
            switch (action) {
                case "open_url": {
                    Uri u = Uri.parse(value);
                    if (!"https".equals(u.getScheme())) return "Можно открывать только https-адреса";
                    a.startActivity(new Intent(Intent.ACTION_VIEW, u));
                    return "Открыто";
                }
                case "open_app": return openApp(a, value);
                case "volume": {
                    int n = Integer.parseInt(value);
                    if (n < 0 || n > 100) return "Громкость должна быть от 0 до 100";
                    AudioManager m = a.getSystemService(AudioManager.class);
                    m.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(m.getStreamMaxVolume(AudioManager.STREAM_MUSIC) * n / 100f), AudioManager.FLAG_SHOW_UI);
                    return "Громкость " + n + "%";
                }
                case "flashlight": {
                    CameraManager c = a.getSystemService(CameraManager.class);
                    for (String id : c.getCameraIdList()) {
                        if (Boolean.TRUE.equals(c.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE))) {
                            c.setTorchMode(id, !"off".equals(value));
                            return "off".equals(value) ? "Фонарик выключен" : "Фонарик включён";
                        }
                    }
                    return "На этом устройстве нет фонарика";
                }
                case "alarm": {
                    if (!value.matches("([01]?\\d|2[0-3]):[0-5]\\d")) return "Не понял время будильника";
                    String[] t = value.split(":");
                    a.startActivity(new Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, Integer.parseInt(t[0]))
                            .putExtra(AlarmClock.EXTRA_MINUTES, Integer.parseInt(t[1])).putExtra(AlarmClock.EXTRA_MESSAGE, "Genius"));
                    return "Передано в «Часы»: " + value;
                }
                case "timer": {
                    int n = Integer.parseInt(value);
                    if (n < 1 || n > 86400) return "Таймер можно поставить до 24 часов";
                    a.startActivity(new Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, n).putExtra(AlarmClock.EXTRA_MESSAGE, "Genius"));
                    return "Передано в «Часы»";
                }
                case "settings": {
                    String s = Settings.ACTION_SETTINGS;
                    switch (value) {
                        case "wifi": s = Settings.ACTION_WIFI_SETTINGS; break;
                        case "bluetooth": s = Settings.ACTION_BLUETOOTH_SETTINGS; break;
                        case "display": s = Settings.ACTION_DISPLAY_SETTINGS; break;
                        case "sound": s = Settings.ACTION_SOUND_SETTINGS; break;
                        case "battery": s = Intent.ACTION_POWER_USAGE_SUMMARY; break;
                    }
                    a.startActivity(new Intent(s));
                    return "Открыто";
                }
                default: return "Такого действия нет";
            }
        } catch (NumberFormatException e) {
            return "Нужно число";
        } catch (Exception e) {
            Log.w("Genius", "device failed", e);
            return "Устройство не смогло это выполнить";
        }
    }

    private static String norm(String s) { return s.toLowerCase(Locale.ROOT).replace('ё', 'е').replaceAll("[^\\p{L}\\p{N}]+", " ").trim(); }

    /** Точное совпадение, иначе самое короткое название, где эти слова есть целиком или в начале. */
    private static String openApp(Activity a, String name) {
        String want = norm(name), label = null, pack = null;
        if (want.isEmpty()) return "Не понял название приложения";
        int best = 0;
        for (ResolveInfo r : a.getPackageManager().queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            String l = String.valueOf(r.loadLabel(a.getPackageManager())), n = norm(l);
            int score = n.equals(want) ? 3 : (" " + n + " ").contains(" " + want + " ") ? 2 : n.startsWith(want) ? 1 : 0;
            if (score > best || (score > 0 && score == best && l.length() < label.length())) { best = score; label = l; pack = r.activityInfo.packageName; }
        }
        Intent i = pack == null ? null : a.getPackageManager().getLaunchIntentForPackage(pack);
        if (i == null) return "Приложение «" + name + "» не найдено";
        a.startActivity(i);
        return "Открыто: " + label;
    }
}
