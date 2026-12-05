package net.streamghor.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The app's own background downloader. Runs as a foreground service (notification bar) so it keeps
 * going with the app in the background, and behaves the same on every phone. Three files at a time,
 * the rest wait in line. A dropped connection is retried and continues where it stopped.
 * Files land in this app's own folder on shared storage (no permission needed, removed on uninstall).
 */
public class DownloadService extends Service {
    static final int QUEUED = 0, RUNNING = 1, WAITING = 2, DONE = 3, ERROR = 4;
    static final String[] WORDS = {"queued", "downloading", "waiting", "done", "error"};
    // same numbers the old system downloader used, so the app's messages stay the same
    static final int NO_SPACE = 1006, LOST = 1004;

    static class Job {
        long id;
        String url, name, title;
        volatile int status, reason;
        volatile long got, size;
        volatile boolean cancelled;
        volatile HttpURLConnection conn;
        boolean claimed; // a worker has it
    }

    // ---- the list of downloads, shared with the plugin (same process) and saved across restarts ----
    private static final LinkedHashMap<Long, Job> jobs = new LinkedHashMap<>();
    private static boolean loaded;

    static File file(Context c, String name) {
        File base = c.getExternalFilesDir(null);
        File dir = new File(base != null ? base : c.getFilesDir(), "downloads");
        dir.mkdirs();
        return new File(dir, name);
    }

    private static void load(Context c) {
        if (loaded) return;
        loaded = true;
        try {
            JSONArray a = new JSONArray(c.getSharedPreferences("downloader", 0).getString("jobs", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Job j = new Job();
                j.id = o.getLong("id");
                j.url = o.getString("url");
                j.name = o.getString("name");
                j.title = o.optString("title", j.name);
                j.status = o.getInt("status");
                j.reason = o.optInt("reason");
                j.size = o.optLong("size", -1);
                if (j.status == RUNNING || j.status == WAITING) j.status = QUEUED; // the app was closed mid-download
                j.got = j.status == DONE ? j.size : file(c, j.name).length();
                jobs.put(j.id, j);
            }
        } catch (Exception ignored) { }
    }

    private static void save(Context c) {
        JSONArray a = new JSONArray();
        try {
            for (Job j : jobs.values()) {
                JSONObject o = new JSONObject();
                o.put("id", j.id).put("url", j.url).put("name", j.name).put("title", j.title);
                o.put("status", j.status).put("reason", j.reason).put("size", j.size);
                a.put(o);
            }
        } catch (Exception ignored) { }
        c.getSharedPreferences("downloader", 0).edit().putString("jobs", a.toString()).apply();
    }

    static synchronized long add(Context c, String url, String name, String title) {
        load(c);
        Job j = new Job();
        j.id = System.currentTimeMillis(); // far above the old system downloader's small numbers
        while (jobs.containsKey(j.id)) j.id++;
        j.url = url;
        j.name = name;
        j.title = title;
        j.size = -1;
        jobs.put(j.id, j);
        save(c);
        return j.id;
    }

    static synchronized List<Job> all(Context c) {
        load(c);
        return new ArrayList<>(jobs.values());
    }

    /** stops it if running, deletes the file, forgets it */
    static synchronized boolean cancel(Context c, long id) {
        load(c);
        Job j = jobs.remove(id);
        if (j == null) return false;
        j.cancelled = true;
        HttpURLConnection conn = j.conn;
        if (conn != null) conn.disconnect();
        file(c, j.name).delete(); // a worker still writing deletes it again on its way out
        save(c);
        return true;
    }

    static boolean active(Job j) {
        return j.status == QUEUED || j.status == RUNNING || j.status == WAITING;
    }

    /** true when something is waiting for a worker (the service must be running) */
    static synchronized boolean idleWork(Context c) {
        load(c);
        for (Job j : jobs.values()) if (j.status == QUEUED && !j.claimed) return true;
        return false;
    }

    // ---- the service ----
    private static final int NOTE = 4711;
    private static final String CHANNEL = "downloads";
    private ExecutorService pool;
    private PowerManager.WakeLock wake;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable tick = this::tick;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        pool = Executors.newFixedThreadPool(3);
        // keeps the processor awake with the screen off; released when the last download ends
        wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "streamghor:downloads");
        wake.acquire();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(ch);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, note("Downloading", "", 0, true), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(NOTE, note("Downloading", "", 0, true));
        } catch (Exception ignored) {
            // restarted by the system while the app is not on screen: carry on without the notification
        }
        synchronized (DownloadService.class) {
            load(this);
            for (final Job j : jobs.values()) {
                if (j.status != QUEUED || j.claimed) continue;
                j.claimed = true;
                pool.execute(() -> {
                    try {
                        run(j);
                    } finally {
                        synchronized (DownloadService.class) {
                            j.claimed = false;
                            j.conn = null;
                            if (active(j)) j.status = QUEUED; // the service was stopped under it: next start continues
                            if (j.cancelled) file(this, j.name).delete();
                            else save(this);
                        }
                    }
                });
            }
        }
        main.removeCallbacks(tick);
        main.post(tick);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        main.removeCallbacks(tick);
        pool.shutdownNow();
        if (wake.isHeld()) wake.release();
        super.onDestroy();
    }

    /** once a second: refresh the notification, and stop the service when nothing is left */
    private void tick() {
        int n = 0;
        long got = 0, size = 0;
        boolean known = true;
        String title = "";
        for (Job j : all(this)) {
            if (!active(j)) continue;
            if (n++ == 0) title = j.title;
            got += j.got;
            if (j.size > 0) size += j.size;
            else known = false;
        }
        if (n == 0) {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
            else stopForeground(true);
            stopSelf();
            return;
        }
        int pct = known && size > 0 ? (int) (got * 100 / size) : 0;
        Notification note = note(n == 1 ? title : "Downloading " + n + " files", known && size > 0 ? pct + "%" : "", pct, !(known && size > 0));
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTE, note);
        main.postDelayed(tick, 1000);
    }

    private Notification note(String title, String text, int pct, boolean unknown) {
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, pct, unknown);
        if (open != null) b.setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        return b.build();
    }

    private void end(Job j, int status, int reason) {
        synchronized (DownloadService.class) {
            j.status = status;
            j.reason = reason;
            if (!j.cancelled) save(this);
        }
    }

    /** downloads one file; on a dropped connection waits and continues from where the file stops */
    private void run(Job j) {
        File f = file(this, j.name);
        byte[] buf = new byte[1 << 16];
        String url = j.url;
        int fails = 0, hops = 0;
        while (!j.cancelled) {
            long before = f.length();
            HttpURLConnection c = null;
            try {
                j.got = before;
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                c.setRequestProperty("Accept-Encoding", "identity"); // the real bytes, so sizes add up
                if (before > 0) c.setRequestProperty("Range", "bytes=" + before + "-");
                j.conn = c;
                int code = c.getResponseCode();
                // http to https (or back) is not followed automatically
                if (code >= 301 && code <= 308 && code != 304 && c.getHeaderField("Location") != null && hops++ < 5) {
                    url = new URL(new URL(url), c.getHeaderField("Location")).toString();
                    continue;
                }
                if (code == 416) {
                    // nothing left to send: either the file is whole, or the saved part is unusable
                    if (j.size > 0 && before >= j.size) {
                        end(j, DONE, 0);
                        return;
                    }
                    f.delete();
                    continue;
                }
                if (code != 200 && code != 206) {
                    end(j, ERROR, code);
                    return;
                }
                boolean append = code == 206;
                if (!append) j.got = before = 0; // the server cannot continue: start over
                long len = -1;
                try {
                    len = Long.parseLong(c.getHeaderField("Content-Length"));
                } catch (Exception ignored) { }
                if (len >= 0) j.size = before + len;
                if (len > f.getParentFile().getUsableSpace()) {
                    end(j, ERROR, NO_SPACE);
                    return;
                }
                end(j, RUNNING, 0);
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(f, append)) {
                    int n;
                    while (!j.cancelled && (n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        j.got += n;
                    }
                }
                if (j.cancelled) return;
                if (j.size > 0 && j.got < j.size) throw new IOException("ended early");
                j.size = j.got;
                end(j, DONE, 0);
                return;
            } catch (IOException e) {
                if (j.cancelled) return;
                if (f.getParentFile().getUsableSpace() < (1 << 20)) {
                    end(j, ERROR, NO_SPACE);
                    return;
                }
                if (f.length() > before) fails = 0; // it moved: not a dead server
                if (++fails > 60) { // about half an hour without a single byte
                    end(j, ERROR, LOST);
                    return;
                }
                j.status = WAITING;
                try {
                    Thread.sleep(Math.min(30, 2 * fails) * 1000L);
                } catch (InterruptedException ie) {
                    return;
                }
            } finally {
                if (c != null) c.disconnect();
            }
        }
    }
}
