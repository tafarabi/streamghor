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

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * The lighter player (Media3 / ExoPlayer): MKV / MP4 / HLS, HEVC where the device supports it, audio
 * languages and subtitles inside the file plus .srt/.vtt files from the server.
 * Used when the viewer picks it in Settings, and when VLC cannot open a file.
 * The screen itself (controls, gestures, menus) is {@link PlayerUi}.
 */
@OptIn(markerClass = UnstableApi.class)
public class StreamGhorPlayerActivity extends Activity implements PlayerUi.Engine, PlayerUi.Host {
    private ExoPlayer player;
    private PlayerView view;
    private PlayerUi pui;
    private boolean triedOnce = false, handedOver = false, hasNext = false, bn = true;
    private int resize = 0;
    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        PlayerUi.immersive(this);

        Intent in = getIntent();
        String url = in.getStringExtra("url");
        String title = in.getStringExtra("title");
        long startMs = in.getLongExtra("startMs", 0);
        hasNext = in.getBooleanExtra("hasNext", false);
        bn = !"en".equals(in.getStringExtra("lang"));

        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this)
                .setEnableDecoderFallback(true)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER);
        player = new ExoPlayer.Builder(this, renderers).build();
        // prefer Bangla, then English audio/subtitles when the file has several
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setPreferredAudioLanguages("bn", "ben", "hi", "en")
                .setPreferredTextLanguages("en", "bn")
                .build());

        view = new PlayerView(this);
        view.setBackgroundColor(Color.BLACK);
        view.setUseController(false); // PlayerUi draws the controls
        view.setPlayer(player);
        view.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        view.setKeepScreenOn(true);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        root.addView(view, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        pui = new PlayerUi(this, root, this, this, title, hasNext, bn);

        MediaItem.Builder item = new MediaItem.Builder().setUri(Uri.parse(url));
        if (url != null && url.contains(".m3u8")) item.setMimeType(MimeTypes.APPLICATION_M3U8);
        List<MediaItem.SubtitleConfiguration> subs = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(in.getStringExtra("subs") == null ? "[]" : in.getStringExtra("subs"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject s = arr.getJSONObject(i);
                String su = s.getString("url");
                String lower = su.toLowerCase();
                String mime = lower.endsWith(".vtt") ? MimeTypes.TEXT_VTT : (lower.endsWith(".ass") || lower.endsWith(".ssa")) ? MimeTypes.TEXT_SSA : MimeTypes.APPLICATION_SUBRIP;
                subs.add(new MediaItem.SubtitleConfiguration.Builder(Uri.parse(su)).setMimeType(mime).setLabel(s.optString("label", "Subtitle"))
                        .setSelectionFlags(i == 0 ? C.SELECTION_FLAG_DEFAULT : 0).build());
            }
        } catch (Exception ignored) { }
        item.setSubtitleConfigurations(subs);
        if (title != null) item.setMediaMetadata(new androidx.media3.common.MediaMetadata.Builder().setTitle(title).build());

        player.addListener(new Player.Listener() {
            @Override public void onPlayerError(PlaybackException error) {
                if (!triedOnce) { triedOnce = true; player.prepare(); player.play(); return; }
                finishWith("error:" + error.getErrorCodeName());
            }
            @Override public void onPlaybackStateChanged(int s) {
                pui.setBuffering(s == Player.STATE_BUFFERING || s == Player.STATE_IDLE);
                if (s == Player.STATE_ENDED) finishWith(hasNext ? "next" : "ended");
                if (s == Player.STATE_READY) ui.postDelayed(checkSeekable, 2500);
            }
        });
        player.setMediaItem(item.build(), startMs);
        player.prepare();
        player.play();
    }

    /** Some files (MKV without an index, servers without byte ranges) can't be seeked by ExoPlayer.
     *  Hand over to the other player at the same spot instead. */
    private final Runnable checkSeekable = new Runnable() {
        @Override public void run() {
            if (handedOver || player == null || isFinishing()) return;
            if (player.isCurrentMediaItemLive()) return;
            if (!player.isCurrentMediaItemSeekable()) {
                handedOver = true;
                pui.hud(bn ? "এই ফাইলে টানা যায় না, অন্য প্লেয়ারে খুলছি…" : "This file can't be seeked here, opening the other player…", 0);
                ui.postDelayed(new Runnable() {
                    @Override public void run() { finishWith("unseekable"); }
                }, 1200);
            }
        }
    };

    // ── PlayerUi.Engine ──
    @Override public boolean isPlaying() { return player != null && player.isPlaying(); }
    @Override public void play() { if (player != null) player.play(); }
    @Override public void pause() { if (player != null) player.pause(); }
    @Override public long position() { return player == null ? 0 : Math.max(0, player.getCurrentPosition()); }
    @Override public long duration() { return player == null || player.getDuration() == C.TIME_UNSET ? 0 : player.getDuration(); }
    @Override public void seekTo(long ms) { if (player != null) player.seekTo(ms); }
    @Override public float speed() { return player == null ? 1f : player.getPlaybackParameters().speed; }
    @Override public void setSpeed(float s) { if (player != null) player.setPlaybackSpeed(s); }
    @Override public List<PlayerUi.Track> audioTracks() { return tracks(C.TRACK_TYPE_AUDIO); }
    @Override public List<PlayerUi.Track> subtitleTracks() { return tracks(C.TRACK_TYPE_TEXT); }

    @Override public int nextFit() {
        resize = (resize + 1) % 3;
        int[] modes = { AspectRatioFrameLayout.RESIZE_MODE_FIT, AspectRatioFrameLayout.RESIZE_MODE_ZOOM, AspectRatioFrameLayout.RESIZE_MODE_FILL };
        view.setResizeMode(modes[resize]);
        return resize;
    }

    private static String langName(String code) {
        if (code == null || code.isEmpty() || code.equals("und")) return null;
        switch (code) {
            case "bn": case "ben": return "বাংলা";
            case "hi": case "hin": return "हिन्दी";
            case "en": case "eng": return "English";
            default:
                String n = new java.util.Locale(code).getDisplayLanguage(java.util.Locale.ENGLISH);
                return n == null || n.isEmpty() ? code : n;
        }
    }

    private List<PlayerUi.Track> tracks(final int type) {
        List<PlayerUi.Track> out = new ArrayList<>();
        if (player == null) return out;
        boolean anyOn = false;
        int n = 0;
        for (Tracks.Group g : player.getCurrentTracks().getGroups()) {
            if (g.getType() != type) continue;
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                Format f = g.getTrackFormat(i);
                n++;
                String lang = langName(f.language);
                String label = f.label != null && !f.label.isEmpty() ? f.label + (lang != null && !f.label.contains(lang) ? " (" + lang + ")" : "")
                        : lang != null ? lang : (type == C.TRACK_TYPE_AUDIO ? (bn ? "অডিও " : "Audio ") : (bn ? "সাবটাইটেল " : "Subtitle ")) + n;
                if (type == C.TRACK_TYPE_AUDIO && f.channelCount > 0) label += f.channelCount >= 6 ? "  · 5.1" : f.channelCount == 2 ? "  · Stereo" : "";
                boolean on = g.isTrackSelected(i);
                anyOn |= on;
                final Tracks.Group group = g;
                final int idx = i;
                out.add(new PlayerUi.Track(label, on, new Runnable() {
                    @Override public void run() {
                        if (player == null) return;
                        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                                .setTrackTypeDisabled(type, false)
                                .setOverrideForType(new TrackSelectionOverride(group.getMediaTrackGroup(), idx))
                                .build());
                    }
                }));
            }
        }
        if (type == C.TRACK_TYPE_TEXT)
            out.add(0, new PlayerUi.Track(null, !anyOn, new Runnable() {
                @Override public void run() {
                    if (player != null) player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
                }
            }));
        return out;
    }

    // ── keys, back, lifecycle ──
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (pui != null && pui.onKey(e)) return true;
        return super.dispatchKeyEvent(e);
    }

    @Override public void finishWith(String reason) {
        if (isFinishing()) return;
        Intent out = new Intent();
        out.putExtra("position", position());
        out.putExtra("duration", duration());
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
        if (player != null) player.pause();
    }

    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (pui != null) pui.release();
        if (player != null) {
            ExoPlayer old = player;
            player = null;
            old.release();
        }
        super.onDestroy();
    }
}
