package net.streamghor.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;
import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.util.VLCVideoLayout;

import java.util.ArrayList;
import java.util.List;

/**
 * The main player on Android phones and TVs, built on VLC's engine (libVLC): plays almost every
 * file (MKV, HEVC, AVI, AC3/DTS audio …) and can seek even in MKVs without an index.
 * The screen itself (controls, gestures, menus) is {@link PlayerUi}.
 * If VLC can't open a file at all, it hands over to the ExoPlayer activity (same result goes back to the app).
 */
public class StreamGhorVlcActivity extends Activity implements PlayerUi.Engine, PlayerUi.Host {
    private LibVLC vlc;
    private MediaPlayer mp;
    private PlayerUi pui;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private long lengthMs = 0, lastTimeMs = 0;
    private boolean started = false, handedOver = false, hasNext = false;
    private String subsJson;
    private int scale = 0;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        PlayerUi.immersive(this);

        Intent in = getIntent();
        String url = in.getStringExtra("url");
        subsJson = in.getStringExtra("subs");
        hasNext = in.getBooleanExtra("hasNext", false);
        long startMs = in.getLongExtra("startMs", 0);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        VLCVideoLayout videoLayout = new VLCVideoLayout(this);
        root.addView(videoLayout, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        pui = new PlayerUi(this, root, this, this, in.getStringExtra("title"), hasNext, !"en".equals(in.getStringExtra("lang")));

        ArrayList<String> opts = new ArrayList<>();
        opts.add("--network-caching=2500");
        opts.add("--http-reconnect");
        opts.add("--audio-time-stretch");
        opts.add("--freetype-rel-fontsize=16");
        opts.add("--sub-autodetect-file");
        try {
            vlc = new LibVLC(this, opts);
            mp = new MediaPlayer(vlc);
        } catch (Throwable t) {
            handOver();
            return;
        }
        mp.attachViews(videoLayout, null, true, false);
        mp.setEventListener(this::onVlcEvent);

        Media m = new Media(vlc, Uri.parse(url));
        m.setHWDecoderEnabled(true, false);
        if (startMs > 0) m.addOption(":start-time=" + (startMs / 1000.0));
        mp.setMedia(m);
        m.release();
        mp.play();
        // still nothing after 25 s → let ExoPlayer try
        ui.postDelayed(new Runnable() {
            @Override public void run() { if (!started) handOver(); }
        }, 25_000);
    }

    private void onVlcEvent(MediaPlayer.Event e) {
        if (mp == null) return;
        switch (e.type) {
            case MediaPlayer.Event.Playing:
                if (!started) {
                    started = true;
                    addSubtitles();
                    preferLanguages();
                }
                pui.setBuffering(false);
                break;
            case MediaPlayer.Event.Buffering:
                if (started) pui.setBuffering(e.getBuffering() < 100f);
                break;
            case MediaPlayer.Event.LengthChanged:
                lengthMs = e.getLengthChanged();
                break;
            case MediaPlayer.Event.TimeChanged:
                lastTimeMs = e.getTimeChanged();
                break;
            case MediaPlayer.Event.EndReached:
                finishWith(hasNext ? "next" : "ended");
                break;
            case MediaPlayer.Event.EncounteredError:
                if (!started) handOver();
                else finishWith("error:vlc");
                break;
            default:
                break;
        }
    }

    private void addSubtitles() {
        try {
            JSONArray arr = new JSONArray(subsJson == null ? "[]" : subsJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject s = arr.getJSONObject(i);
                mp.addSlave(0 /* subtitle */, Uri.parse(s.getString("url")), false);
            }
        } catch (Throwable ignored) { }
    }

    /** Bangla audio first, then Hindi; subtitles stay off unless the viewer picks one */
    private void preferLanguages() {
        ui.postDelayed(new Runnable() {
            @Override public void run() {
                if (mp == null) return;
                MediaPlayer.TrackDescription[] a = mp.getAudioTracks();
                if (a == null) return;
                String[][] prefs = { { "bengali", "bangla", "বাংলা", "[ben", "[bn" }, { "hindi", "[hin", "[hi]" } };
                for (String[] p : prefs)
                    for (MediaPlayer.TrackDescription t : a) {
                        String n = t.name == null ? "" : t.name.toLowerCase();
                        for (String k : p) if (t.id >= 0 && n.contains(k)) { mp.setAudioTrack(t.id); return; }
                    }
            }
        }, 1200);
    }

    // ── PlayerUi.Engine ──
    @Override public boolean isPlaying() { return mp != null && mp.isPlaying(); }
    @Override public void play() { if (mp != null) mp.play(); }
    @Override public void pause() { if (mp != null) mp.pause(); }
    @Override public long position() { return Math.max(0, lastTimeMs); }
    @Override public long duration() { return lengthMs; }
    @Override public void seekTo(long ms) { if (mp != null) { mp.setTime(ms); lastTimeMs = ms; } }
    @Override public float speed() { return mp == null ? 1f : mp.getRate(); }
    @Override public void setSpeed(float s) { if (mp != null) mp.setRate(s); }

    private static String niceTrack(String n) {
        if (n == null) return "";
        String l = n.toLowerCase();
        String lang = l.contains("bengali") || l.contains("bangla") || l.contains("[ben") ? "বাংলা" : l.contains("hindi") || l.contains("[hin") ? "हिन्दी" : l.contains("english") || l.contains("[eng") ? "English" : null;
        return lang == null ? n : lang + "  ·  " + n;
    }

    @Override public List<PlayerUi.Track> audioTracks() {
        List<PlayerUi.Track> out = new ArrayList<>();
        if (mp == null) return out;
        MediaPlayer.TrackDescription[] a = mp.getAudioTracks();
        int cur = mp.getAudioTrack();
        if (a != null)
            for (MediaPlayer.TrackDescription t : a) {
                if (t.id < 0) continue;
                final int id = t.id;
                out.add(new PlayerUi.Track(niceTrack(t.name), id == cur, new Runnable() {
                    @Override public void run() { if (mp != null) mp.setAudioTrack(id); }
                }));
            }
        return out;
    }

    @Override public List<PlayerUi.Track> subtitleTracks() {
        List<PlayerUi.Track> out = new ArrayList<>();
        if (mp == null) return out;
        MediaPlayer.TrackDescription[] s = mp.getSpuTracks();
        int cur = mp.getSpuTrack();
        out.add(new PlayerUi.Track(null, cur < 0, new Runnable() {
            @Override public void run() { if (mp != null) mp.setSpuTrack(-1); }
        }));
        if (s != null)
            for (MediaPlayer.TrackDescription t : s) {
                if (t.id < 0) continue;
                final int id = t.id;
                out.add(new PlayerUi.Track(niceTrack(t.name), id == cur, new Runnable() {
                    @Override public void run() { if (mp != null) mp.setSpuTrack(id); }
                }));
            }
        return out;
    }

    @Override public int nextFit() {
        scale = (scale + 1) % 3;
        MediaPlayer.ScaleType[] t = { MediaPlayer.ScaleType.SURFACE_BEST_FIT, MediaPlayer.ScaleType.SURFACE_FIT_SCREEN, MediaPlayer.ScaleType.SURFACE_FILL };
        if (mp != null) mp.setVideoScale(t[scale]);
        return scale;
    }

    // ── keys, back, lifecycle ──
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (pui != null && pui.onKey(e)) return true;
        return super.dispatchKeyEvent(e);
    }

    private void handOver() {
        if (handedOver) return;
        handedOver = true;
        Intent i = new Intent(this, StreamGhorPlayerActivity.class);
        i.putExtras(getIntent());
        i.addFlags(Intent.FLAG_ACTIVITY_FORWARD_RESULT);
        startActivity(i);
        finish();
    }

    @Override public void finishWith(String reason) {
        if (isFinishing()) return;
        Intent out = new Intent();
        out.putExtra("position", Math.max(lastTimeMs, 0));
        out.putExtra("duration", lengthMs);
        out.putExtra("reason", reason);
        setResult(RESULT_OK, out);
        finish();
    }

    @Override public void onBackPressed() {
        if (pui != null && pui.onBack()) return;
        finishWith("back");
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) PlayerUi.immersive(this);
    }

    @Override protected void onPause() {
        super.onPause();
        if (mp != null && mp.isPlaying()) mp.pause();
    }

    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (pui != null) pui.release();
        if (mp != null) {
            MediaPlayer old = mp;
            mp = null; // the screen's last questions get "not playing" instead of a released player
            try { old.stop(); old.detachViews(); } catch (Throwable ignored) { }
            old.release();
        }
        if (vlc != null) { vlc.release(); vlc = null; }
        super.onDestroy();
    }
}
