// CatchCount: the alarms of the Android app (v7.028). The shared part of the plugin (called from the page) and of the receiver
// (called by the system at the moment). Nothing here depends on Capacitor or on the page: when the alarm goes off the page may be
// frozen or the app killed - the system starts the receiver and the receiver rings by itself.
package __PACKAGE__;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import java.util.Iterator;
import org.json.JSONException;
import org.json.JSONObject;

public final class AlarmCore {
    public static final String ACTION = "app.catchcount.ALARM";
    // the notification channel of the shade: important (lights up the screen / goes to the watch) but SILENT - the sound and the
    // vibration are made by the receiver itself with the "alarm" audio usage
    // v7.029: the channel VIBRATES now (v7.028 had it silent: a silent phone notification is not alerted on a smartwatch). Android does not
    // change the settings of a channel that exists, so it is a new id; the old one is deleted.
    public static final String CHANNEL = "cc-alarm-shade2";
    private static final String OLD_CHANNEL = "cc-alarm-shade";
    private static final String PREFS = "catchcount_alarms";
    private static final String KEY = "list";
    private static final long[] PATTERN = {0, 800, 300, 800, 300, 800};
    private static final long RING_LIMIT_MS = 7000;

    private AlarmCore() {}

    // ---- the list of the pending alarms (kept so that the page can ask what is pending) -----------------------------------------

    private static synchronized JSONObject load(Context c) {
        try {
            String s = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "{}");
            return new JSONObject(s);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static synchronized void save(Context c, JSONObject o) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, o.toString()).apply();
    }

    public static synchronized JSONObject pending(Context c) {
        return load(c);
    }

    private static synchronized void remember(Context c, int id, long at, String title, String body) {
        try {
            JSONObject all = load(c);
            JSONObject one = new JSONObject();
            one.put("at", at);
            one.put("title", title == null ? "" : title);
            one.put("body", body == null ? "" : body);
            all.put(String.valueOf(id), one);
            save(c, all);
        } catch (JSONException e) {
            // not kept: the alarm itself is still scheduled
        }
    }

    private static synchronized void forget(Context c, int id) {
        JSONObject all = load(c);
        all.remove(String.valueOf(id));
        save(c, all);
    }

    // ---- scheduling ---------------------------------------------------------------------------------------------------------

    private static PendingIntent firePending(Context c, int id, String title, String body, int flags) {
        Intent i = new Intent(c, AlarmReceiver.class);
        i.setAction(ACTION);
        i.setData(Uri.parse("catchcount://alarm/" + id)); // makes every alarm a different intent
        i.putExtra("id", id);
        i.putExtra("title", title);
        i.putExtra("body", body);
        return PendingIntent.getBroadcast(c, id, i, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent openAppPending(Context c) {
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (launch == null) return null;
        return PendingIntent.getActivity(c, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** schedules one alarm; returns "alarmclock" (the exact one, not delayed by Doze) or "inexact" (the fallback without the permission) */
    public static String schedule(Context c, int id, long at, String title, String body) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent fire = firePending(c, id, title, body, PendingIntent.FLAG_UPDATE_CURRENT);
        String mode;
        try {
            // the same call the clock apps use: the system treats it as the next alarm of the phone and does not delay it in Doze
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, openAppPending(c)), fire);
            mode = "alarmclock";
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire); // no permission for exact alarms: as exact as the system allows
            mode = "inexact";
        }
        remember(c, id, at, title, body);
        return mode;
    }

    public static void cancel(Context c, int id, boolean dismiss) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent fire = firePending(c, id, "", "", PendingIntent.FLAG_NO_CREATE); // null when there is no such alarm
        if (fire != null) {
            am.cancel(fire);
            fire.cancel();
        }
        forget(c, id);
        if (dismiss) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.cancel(id);
        }
    }

    public static int cancelAll(Context c) {
        JSONObject all = load(c);
        int n = 0;
        Iterator<String> it = all.keys();
        java.util.ArrayList<Integer> ids = new java.util.ArrayList<>();
        while (it.hasNext()) {
            try {
                ids.add(Integer.parseInt(it.next()));
            } catch (NumberFormatException e) {
                // not an id
            }
        }
        for (int id : ids) {
            cancel(c, id, false);
            n++;
        }
        return n;
    }

    // ---- ringing --------------------------------------------------------------------------------------------------------------

    public static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm.getNotificationChannel(OLD_CHANNEL) != null) nm.deleteNotificationChannel(OLD_CHANNEL);
        if (nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Сигнали на таймерите", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Известието при край на брояч, етап на състезание и напомняне на въдица (звукът е отделно, като на будилник; вибрацията е и тук, за да вибрира и часовникът)");
        ch.setSound(null, null);
        ch.enableVibration(true);
        ch.setVibrationPattern(PATTERN); // the alarm's own vibration (USAGE_ALARM) starts right after and takes over on the phone
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    private static void showNotification(Context c, int id, String title, String body) {
        ensureChannel(c);
        int icon = c.getResources().getIdentifier("ic_stat_catchcount", "drawable", c.getPackageName());
        if (icon == 0) icon = android.R.drawable.ic_lock_idle_alarm;
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(icon)
            .setContentTitle(title == null || title.isEmpty() ? "CatchCount" : title)
            .setContentText(body == null ? "" : body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body == null ? "" : body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setColor(0xFF0E7490)
            .setAutoCancel(true)
            .setWhen(System.currentTimeMillis());
        PendingIntent open = openAppPending(c);
        if (open != null) b.setContentIntent(open);
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(id, b.build()); // without the notifications permission this does nothing, the sound still plays
    }

    private static AudioAttributes alarmAttributes() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
    }

    private static void vibrate(Context c) {
        Vibrator v = (Vibrator) c.getSystemService(Context.VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) return;
        if (Build.VERSION.SDK_INT >= 26) {
            v.vibrate(VibrationEffect.createWaveform(PATTERN, -1), alarmAttributes()); // as an alarm: also when the phone is on vibrate
        } else {
            v.vibrate(PATTERN, -1, alarmAttributes());
        }
    }

    /** One ring: the notification, the vibration and the sound (3 x 880 Hz), then done.run(). Everything is closed within RING_LIMIT_MS. */
    public static void ring(Context context, int id, String title, String body, Runnable done) {
        final Context c = context.getApplicationContext();
        forget(c, id);
        new Ringer(c, done).start(id, title, body);
    }

    private static final class Ringer implements MediaPlayer.OnCompletionListener, MediaPlayer.OnErrorListener {
        private final Context c;
        private final Runnable done;
        private final Handler handler = new Handler(Looper.getMainLooper());
        private PowerManager.WakeLock lock;
        private MediaPlayer player;
        private AudioFocusRequest focus;
        private boolean finished;

        Ringer(Context c, Runnable done) {
            this.c = c;
            this.done = done;
        }

        void start(int id, String title, String body) {
            try {
                PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
                lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "catchcount:alarm");
                lock.acquire(RING_LIMIT_MS + 3000);
            } catch (Exception e) {
                lock = null;
            }
            try {
                showNotification(c, id, title, body);
            } catch (Exception e) {
                // no notification: the sound is more important
            }
            try {
                vibrate(c);
            } catch (Exception e) {
                // no vibration
            }
            handler.postDelayed(new Runnable() {
                @Override
                public void run() {
                    finish();
                }
            }, RING_LIMIT_MS);
            try {
                play();
            } catch (Exception e) {
                finish();
            }
        }

        private void play() throws Exception {
            int raw = c.getResources().getIdentifier("signal", "raw", c.getPackageName());
            if (raw == 0) {
                finish();
                return;
            }
            AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
            AudioAttributes attrs = alarmAttributes();
            if (Build.VERSION.SDK_INT >= 26) {
                focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attrs).build();
                am.requestAudioFocus(focus);
            } else {
                am.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            }
            player = new MediaPlayer();
            player.setAudioAttributes(attrs);
            AssetFileDescriptor afd = c.getResources().openRawResourceFd(raw);
            try {
                player.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            } finally {
                afd.close();
            }
            player.setOnCompletionListener(this);
            player.setOnErrorListener(this);
            player.prepare();
            player.start();
        }

        @Override
        public void onCompletion(MediaPlayer mp) {
            finish();
        }

        @Override
        public boolean onError(MediaPlayer mp, int what, int extra) {
            finish();
            return true;
        }

        private void finish() {
            if (finished) return;
            finished = true;
            handler.removeCallbacksAndMessages(null);
            try {
                if (player != null) {
                    player.release();
                    player = null;
                }
            } catch (Exception e) {
                // already released
            }
            try {
                AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
                if (Build.VERSION.SDK_INT >= 26) {
                    if (focus != null) am.abandonAudioFocusRequest(focus);
                } else {
                    am.abandonAudioFocus(null);
                }
            } catch (Exception e) {
                // no focus to give back
            }
            try {
                if (lock != null && lock.isHeld()) lock.release();
            } catch (Exception e) {
                // already released
            }
            if (done != null) done.run();
        }
    }
}
