package app.genius;

import static org.junit.Assert.assertEquals;

import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class DeviceTest {
    @Test
    public void actions() {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();
        MainActivity a = (MainActivity) InstrumentationRegistry.getInstrumentation().startActivitySync(
                new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        AudioManager m = c.getSystemService(AudioManager.class);
        int max = m.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        assertEquals("Громкость 100%", Device.run(a, "volume", "100"));
        assertEquals(max, m.getStreamVolume(AudioManager.STREAM_MUSIC));
        assertEquals("Громкость 0%", Device.run(a, "volume", "0"));
        assertEquals(0, m.getStreamVolume(AudioManager.STREAM_MUSIC));
        assertEquals("Громкость должна быть от 0 до 100", Device.run(a, "volume", "900"));
        assertEquals("Нужно число", Device.run(a, "volume", "громко"));
        assertEquals("Можно открывать только https-адреса", Device.run(a, "open_url", "file:///etc/hosts"));
        assertEquals("Не понял время будильника", Device.run(a, "alarm", "25:00"));
        assertEquals("Такого действия нет", Device.run(a, "wipe", ""));
        assertEquals("Приложение «Нет Такого» не найдено", Device.run(a, "open_app", "Нет Такого"));
        assertEquals("Передано в «Часы»: 7:30", Device.run(a, "alarm", "7:30"));
        assertEquals("Открыто", Device.run(a, "settings", "wifi"));
        assertEquals("Открыто: Settings", Device.run(a, "open_app", "settings"));
    }
}
