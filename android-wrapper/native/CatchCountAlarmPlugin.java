// CatchCount: the plugin the page talks to (window.Capacitor.Plugins.CatchCountAlarm). v7.028
package __PACKAGE__;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Iterator;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "CatchCountAlarm")
public class CatchCountAlarmPlugin extends Plugin {

    @Override
    public void load() {
        try {
            AlarmCore.ensureChannel(getContext());
        } catch (Exception e) {
            // the channel is created again at the first alarm
        }
    }

    /** schedule({ alarms: [{ id, at (ms), title, body }] }) -> { count, mode, failed } */
    @PluginMethod
    public void schedule(PluginCall call) {
        try {
            JSArray list = call.getArray("alarms");
            if (list == null) {
                call.reject("alarms is missing");
                return;
            }
            int count = 0;
            int failed = 0;
            String mode = "alarmclock";
            String error = null;
            for (int i = 0; i < list.length(); i++) {
                try {
                    JSONObject a = list.getJSONObject(i);
                    String m = AlarmCore.schedule(getContext(), a.getInt("id"), a.getLong("at"), a.optString("title", ""), a.optString("body", ""));
                    if (!"alarmclock".equals(m)) mode = m;
                    count++;
                } catch (Exception e) {
                    failed++;
                    error = String.valueOf(e.getMessage());
                }
            }
            JSObject out = new JSObject();
            out.put("count", count);
            out.put("failed", failed);
            out.put("mode", mode);
            if (error != null) out.put("error", error);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("schedule: " + e.getMessage(), e);
        }
    }

    /** cancel({ ids: [..] }) - takes the alarms back and removes their notifications from the shade */
    @PluginMethod
    public void cancel(PluginCall call) {
        try {
            JSArray ids = call.getArray("ids");
            int n = 0;
            if (ids != null) {
                for (int i = 0; i < ids.length(); i++) {
                    AlarmCore.cancel(getContext(), ids.getInt(i), true);
                    n++;
                }
            }
            JSObject out = new JSObject();
            out.put("count", n);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("cancel: " + e.getMessage(), e);
        }
    }

    /** takes back everything that is still ahead (the notifications already in the shade stay) */
    @PluginMethod
    public void cancelAll(PluginCall call) {
        try {
            JSObject out = new JSObject();
            out.put("count", AlarmCore.cancelAll(getContext()));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("cancelAll: " + e.getMessage(), e);
        }
    }

    /** pending() -> { alarms: [{ id, at, title }] } as the native side remembers them */
    @PluginMethod
    public void pending(PluginCall call) {
        try {
            JSONObject all = AlarmCore.pending(getContext());
            JSONArray arr = new JSONArray();
            Iterator<String> it = all.keys();
            while (it.hasNext()) {
                String k = it.next();
                JSONObject one = all.getJSONObject(k);
                JSONObject row = new JSONObject();
                row.put("id", Integer.parseInt(k));
                row.put("at", one.optLong("at"));
                row.put("title", one.optString("title"));
                arr.put(row);
            }
            JSObject out = new JSObject();
            out.put("alarms", arr);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("pending: " + e.getMessage(), e);
        }
    }

    /** everything on the phone that decides whether an alarm is heard */
    @PluginMethod
    public void getState(PluginCall call) {
        try {
            Context c = getContext();
            JSObject out = new JSObject();
            out.put("nativeVersion", 2); // 1 = v7.028 (silent shade channel), 2 = v7.029b (the shade channel vibrates, for the watch)
            out.put("sdk", Build.VERSION.SDK_INT);
            out.put("manufacturer", Build.MANUFACTURER);
            out.put("model", Build.MODEL);
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            out.put("exactAllowed", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms());
            AudioManager au = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
            out.put("ringerMode", au.getRingerMode()); // 0 silent, 1 vibrate, 2 normal
            out.put("alarmVolume", au.getStreamVolume(AudioManager.STREAM_ALARM));
            out.put("alarmVolumeMax", au.getStreamMaxVolume(AudioManager.STREAM_ALARM));
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            out.put("notificationsEnabled", nm.areNotificationsEnabled());
            if (Build.VERSION.SDK_INT >= 23) out.put("interruptionFilter", nm.getCurrentInterruptionFilter()); // 1 all, 2 priority, 3 none, 4 alarms only
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = nm.getNotificationChannel(AlarmCore.CHANNEL);
                out.put("channelImportance", ch == null ? -1 : ch.getImportance());
                out.put("channelId", AlarmCore.CHANNEL);
                out.put("channelVibrates", ch != null && ch.shouldVibrate());
            }
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            out.put("batteryUnrestricted", pm.isIgnoringBatteryOptimizations(c.getPackageName()));
            out.put("powerSave", pm.isPowerSaveMode());
            out.put("pendingCount", AlarmCore.pending(c).length());
            call.resolve(out);
        } catch (Exception e) {
            call.reject("getState: " + e.getMessage(), e);
        }
    }

    /** openSettings({ kind: "exact" | "battery" | "notifications" }) opens the system screen of the setting */
    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Context c = getContext();
            String kind = call.getString("kind", "notifications");
            Intent i;
            if ("exact".equals(kind) && Build.VERSION.SDK_INT >= 31) {
                i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + c.getPackageName()));
            } else if ("battery".equals(kind)) {
                i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            } else if (Build.VERSION.SDK_INT >= 26) {
                i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName());
            } else {
                i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName()));
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("openSettings: " + e.getMessage(), e);
        }
    }
}
