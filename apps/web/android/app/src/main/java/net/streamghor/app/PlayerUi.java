package net.streamghor.app;

import android.app.Activity;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.PorterDuff;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.LayerDrawable;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The player screen (controls, gestures, menus) shared by both engines: the VLC activity and the
 * ExoPlayer activity only play the video and answer the questions in {@link Engine}.
 *
 * Touch: tap = show/hide controls, double-tap sides = ±10 s, double-tap middle = play/pause,
 * drag sideways = seek, drag up/down on the right = volume, on the left = brightness.
 * TV remote: OK = play/pause, left/right = ±10 s, up/down = show the controls.
 */
class PlayerUi {
    interface Engine {
        boolean isPlaying();
        void play();
        void pause();
        long position();
        long duration();
        void seekTo(long ms);
        float speed();
        void setSpeed(float s);
        List<Track> audioTracks();
        /** the first entry turns subtitles off (its label is null) */
        List<Track> subtitleTracks();
        /** switches to the next picture fit and returns it: 0 whole picture, 1 zoom, 2 stretch */
        int nextFit();
    }

    interface Host {
        void finishWith(String reason);
    }

    static class Track {
        final String label;
        final boolean on;
        final Runnable pick;

        Track(String label, boolean on, Runnable pick) {
            this.label = label;
            this.on = on;
            this.pick = pick;
        }
    }

    private interface Pick {
        void run(int which);
    }

    private static final int GOLD = 0xFFE6B450, INK = 0xFF070B14, PANEL = 0xF50B1120, GLASS = 0x33FFFFFF;
    private static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT, WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    private final Activity a;
    private final Engine e;
    private final Host host;
    private final boolean bn, hasNext;
    private final float d;
    private final AudioManager audio;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private FrameLayout controls, sheet;
    private LinearLayout hud;
    private ImageView hudIcon, playBtn;
    private TextView hudText, timeNow, timeLen, speedLabel;
    private ProgressBar spinner;
    private View unlockBtn, center;
    private SeekBar bar;

    private boolean shown = true, shownPlaying = false, dragging = false, keySeeking = false, locked = false, released = false;
    // gestures
    private int mode = 0; // 0 none, 1 seek, 2 volume, 3 brightness
    private long seekStart, seekTo;
    private float startLevel;
    private int skipSecs = 0;

    private final Runnable hideHud = new Runnable() {
        @Override public void run() { hud.setVisibility(View.GONE); }
    };
    private final Runnable hide = new Runnable() {
        @Override public void run() { if (e.isPlaying() && !dragging && sheet.getVisibility() != View.VISIBLE) show(false); }
    };
    private final Runnable resetSkip = new Runnable() {
        @Override public void run() { skipSecs = 0; }
    };
    private final Runnable hideUnlock = new Runnable() {
        @Override public void run() { unlockBtn.setVisibility(View.GONE); }
    };
    private final Runnable keySeek = new Runnable() {
        @Override public void run() {
            long len = e.duration();
            if (len > 0) e.seekTo(len * bar.getProgress() / 1000);
            keySeeking = false;
        }
    };
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (released) return;
            long pos = e.position(), len = e.duration();
            if (!dragging && !keySeeking && mode != 1) {
                timeNow.setText(fmt(pos));
                if (len > 0) bar.setProgress((int) (1000L * pos / len));
            }
            timeLen.setText(len > 0 ? fmt(len) : "");
            boolean playing = e.isPlaying();
            if (playing != shownPlaying) {
                shownPlaying = playing;
                playBtn.setImageDrawable(new Ic(playing ? Ic.PAUSE : Ic.PLAY, INK));
                if (playing) bump();
            }
            ui.postDelayed(this, 400);
        }
    };
    /** another app starts playing sound (a call, music): stop ours */
    private final AudioManager.OnAudioFocusChangeListener focus = new AudioManager.OnAudioFocusChangeListener() {
        @Override public void onAudioFocusChange(int change) {
            if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                if (!released && e.isPlaying()) e.pause();
            }
        }
    };

    PlayerUi(Activity activity, FrameLayout root, Engine engine, Host h, String title, boolean hasNextEpisode, boolean bangla) {
        a = activity;
        e = engine;
        host = h;
        hasNext = hasNextEpisode;
        bn = bangla;
        d = a.getResources().getDisplayMetrics().density;
        audio = (AudioManager) a.getSystemService(Context.AUDIO_SERVICE);
        audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);

        View touch = new View(a);
        root.addView(touch, new FrameLayout.LayoutParams(MATCH, MATCH));
        setupGestures(touch);

        controls = new FrameLayout(a);
        View shadeTop = new View(a);
        shadeTop.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { 0xE6070B14, 0x00070B14 }));
        controls.addView(shadeTop, new FrameLayout.LayoutParams(MATCH, dp(120), Gravity.TOP));
        View shadeBottom = new View(a);
        shadeBottom.setBackground(new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, new int[] { 0xF2070B14, 0x00070B14 }));
        controls.addView(shadeBottom, new FrameLayout.LayoutParams(MATCH, dp(190), Gravity.BOTTOM));
        controls.addView(buildTop(title), new FrameLayout.LayoutParams(MATCH, WRAP, Gravity.TOP));
        center = buildCenter();
        controls.addView(center, new FrameLayout.LayoutParams(WRAP, WRAP, Gravity.CENTER));
        controls.addView(buildBottom(), new FrameLayout.LayoutParams(MATCH, WRAP, Gravity.BOTTOM));
        root.addView(controls, new FrameLayout.LayoutParams(MATCH, MATCH));

        spinner = new ProgressBar(a);
        spinner.setIndeterminate(true);
        spinner.getIndeterminateDrawable().setColorFilter(GOLD, PorterDuff.Mode.SRC_IN);
        root.addView(spinner, new FrameLayout.LayoutParams(dp(56), dp(56), Gravity.CENTER));

        hud = new LinearLayout(a);
        hud.setGravity(Gravity.CENTER_VERTICAL);
        hud.setPadding(dp(18), dp(10), dp(20), dp(10));
        hud.setBackground(round(0xE60B1120, dp(24)));
        hudIcon = new ImageView(a);
        LinearLayout.LayoutParams il = new LinearLayout.LayoutParams(dp(22), dp(22));
        il.setMargins(0, 0, dp(10), 0);
        hud.addView(hudIcon, il);
        hudText = text("", 17, true);
        hudText.setGravity(Gravity.CENTER);
        hud.addView(hudText);
        hud.setVisibility(View.GONE);
        FrameLayout.LayoutParams hl = new FrameLayout.LayoutParams(WRAP, WRAP, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        hl.topMargin = dp(78);
        root.addView(hud, hl);

        unlockBtn = pill(Ic.UNLOCK, s("Unlock", "আনলক"), GOLD, INK, new View.OnClickListener() {
            @Override public void onClick(View v) { setLocked(false); }
        });
        unlockBtn.setVisibility(View.GONE);
        FrameLayout.LayoutParams ul = new FrameLayout.LayoutParams(WRAP, WRAP, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        ul.bottomMargin = dp(36);
        root.addView(unlockBtn, ul);

        sheet = new FrameLayout(a);
        sheet.setVisibility(View.GONE);
        root.addView(sheet, new FrameLayout.LayoutParams(MATCH, MATCH));

        setBuffering(true);
        ui.post(tick);
    }

    // ── what the activities call ──────────────────────────────────────────────
    /** loading or re-buffering: a spinner replaces the play button */
    void setBuffering(boolean on) {
        if (released) return;
        spinner.setVisibility(on ? View.VISIBLE : View.GONE);
        center.setVisibility(on ? View.INVISIBLE : View.VISIBLE);
    }

    /** a short message near the top of the screen; keepMs 0 = until the next one */
    void hud(String text, long keepMs) {
        showHud(-1, text, keepMs);
    }

    /** true = the key was used here */
    boolean onKey(KeyEvent ev) {
        if (released || ev.getAction() != KeyEvent.ACTION_DOWN) return false;
        int k = ev.getKeyCode();
        boolean ok = k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER;
        if (k == KeyEvent.KEYCODE_BACK) return false; // goes to onBack()
        if (sheet.getVisibility() == View.VISIBLE) return false; // the menu handles its own focus
        if (locked) {
            if (ok && unlockBtn.getVisibility() == View.VISIBLE) return false; // press the Unlock button
            showUnlock();
            return true;
        }
        if (k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || k == KeyEvent.KEYCODE_MEDIA_PLAY || k == KeyEvent.KEYCODE_MEDIA_PAUSE) { togglePlay(); return true; }
        if (k == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) { skip(30); return true; }
        if (k == KeyEvent.KEYCODE_MEDIA_REWIND) { skip(-30); return true; }
        if (!shown) {
            if (ok) { togglePlay(); show(true); playBtn.requestFocus(); return true; }
            if (k == KeyEvent.KEYCODE_DPAD_LEFT) { skip(-10); showHud(Ic.REW, "−10 " + s("s", "সে"), 600); return true; }
            if (k == KeyEvent.KEYCODE_DPAD_RIGHT) { skip(10); showHud(Ic.FWD, "+10 " + s("s", "সে"), 600); return true; }
            if (k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN) { show(true); playBtn.requestFocus(); return true; }
        } else bump();
        return false;
    }

    /** true = Back closed a menu or was blocked by the screen lock */
    boolean onBack() {
        if (sheet.getVisibility() == View.VISIBLE) { closeSheet(); return true; }
        if (locked) { showUnlock(); return true; }
        return false;
    }

    void release() {
        released = true;
        ui.removeCallbacksAndMessages(null);
        audio.abandonAudioFocus(focus);
    }

    static void immersive(Activity a) {
        a.getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    // ── layout ────────────────────────────────────────────────────────────────
    private View buildTop(String title) {
        LinearLayout row = new LinearLayout(a);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(18), dp(14), dp(18), dp(14));
        row.addView(iconBtn(Ic.BACK, 42, GLASS, Color.WHITE, 0, new View.OnClickListener() {
            @Override public void onClick(View v) { host.finishWith("back"); }
        }));
        TextView name = text(title == null ? "" : title, 16, true);
        name.setSingleLine(true);
        name.setEllipsize(TextUtils.TruncateAt.END);
        name.setPadding(dp(14), 0, dp(14), 0);
        row.addView(name, new LinearLayout.LayoutParams(0, WRAP, 1f));
        row.addView(iconBtn(Ic.LOCK, 42, GLASS, Color.WHITE, 0, new View.OnClickListener() {
            @Override public void onClick(View v) { setLocked(true); }
        }));
        return row;
    }

    private View buildCenter() {
        LinearLayout row = new LinearLayout(a);
        row.setGravity(Gravity.CENTER);
        row.addView(iconBtn(Ic.REW, 54, GLASS, Color.WHITE, 24, new View.OnClickListener() {
            @Override public void onClick(View v) { skip(-10); }
        }));
        playBtn = iconBtn(Ic.PLAY, 74, GOLD, INK, 24, new View.OnClickListener() {
            @Override public void onClick(View v) { togglePlay(); }
        });
        row.addView(playBtn);
        row.addView(iconBtn(Ic.FWD, 54, GLASS, Color.WHITE, 24, new View.OnClickListener() {
            @Override public void onClick(View v) { skip(10); }
        }));
        return row;
    }

    private View buildBottom() {
        LinearLayout col = new LinearLayout(a);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(18), 0, dp(18), dp(14));

        LinearLayout seek = new LinearLayout(a);
        seek.setGravity(Gravity.CENTER_VERTICAL);
        timeNow = text("0:00", 13, true);
        timeNow.setMinWidth(dp(50));
        timeLen = text("", 13, false);
        timeLen.setAlpha(0.7f);
        timeLen.setMinWidth(dp(50));
        timeLen.setGravity(Gravity.END);
        bar = new SeekBar(a);
        bar.setMax(1000);
        bar.setPadding(dp(12), 0, dp(12), 0);
        int inset = dp(13); // a 30dp tall touch area with a 4dp line in the middle
        Drawable track = new InsetDrawable(round(0x40FFFFFF, dp(2)), 0, inset, 0, inset);
        Drawable fill = new ClipDrawable(new InsetDrawable(round(GOLD, dp(2)), 0, inset, 0, inset), Gravity.START, ClipDrawable.HORIZONTAL);
        LayerDrawable line = new LayerDrawable(new Drawable[] { track, fill });
        line.setId(0, android.R.id.background);
        line.setId(1, android.R.id.progress);
        bar.setProgressDrawable(line);
        GradientDrawable thumb = new GradientDrawable();
        thumb.setShape(GradientDrawable.OVAL);
        thumb.setColor(GOLD);
        thumb.setSize(dp(16), dp(16));
        bar.setThumb(thumb);
        bar.setSplitTrack(false);
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar sb, int p, boolean user) {
                if (!user) return;
                long len = e.duration();
                if (len > 0) timeNow.setText(fmt(len * p / 1000));
                if (!dragging) {
                    // moved with the remote's left/right keys: seek once the presses stop
                    keySeeking = true;
                    ui.removeCallbacks(keySeek);
                    ui.postDelayed(keySeek, 350);
                    bump();
                }
            }
            @Override public void onStartTrackingTouch(SeekBar sb) { dragging = true; ui.removeCallbacks(hide); }
            @Override public void onStopTrackingTouch(SeekBar sb) {
                dragging = false;
                long len = e.duration();
                if (len > 0) e.seekTo(len * sb.getProgress() / 1000);
                bump();
            }
        });
        seek.addView(timeNow);
        seek.addView(bar, new LinearLayout.LayoutParams(0, dp(30), 1f));
        seek.addView(timeLen);
        col.addView(seek, new LinearLayout.LayoutParams(MATCH, WRAP));

        LinearLayout actions = new LinearLayout(a);
        actions.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        actions.setPadding(0, dp(6), 0, 0);
        actions.addView(pill(Ic.AUDIO, s("Audio", "অডিও"), GLASS, Color.WHITE, new View.OnClickListener() {
            @Override public void onClick(View v) { chooseAudio(); }
        }));
        actions.addView(pill(Ic.SUBS, s("Subtitles", "সাবটাইটেল"), GLASS, Color.WHITE, new View.OnClickListener() {
            @Override public void onClick(View v) { chooseSubs(); }
        }));
        LinearLayout speed = pill(Ic.SPEED, "1×", GLASS, Color.WHITE, new View.OnClickListener() {
            @Override public void onClick(View v) { chooseSpeed(); }
        });
        speedLabel = (TextView) speed.getChildAt(1);
        actions.addView(speed);
        actions.addView(pill(Ic.FIT, s("Fit", "স্ক্রিন"), GLASS, Color.WHITE, new View.OnClickListener() {
            @Override public void onClick(View v) {
                String[] names = { s("Whole picture", "পুরো ছবি"), s("Zoom to fill", "স্ক্রিন জুড়ে (জুম)"), s("Stretch", "টেনে ভরানো") };
                showHud(Ic.FIT, names[e.nextFit() % 3], 900);
            }
        }));
        if (hasNext)
            actions.addView(pill(Ic.NEXT, s("Next episode", "পরের পর্ব"), GOLD, INK, new View.OnClickListener() {
                @Override public void onClick(View v) { host.finishWith("next"); }
            }));
        col.addView(actions, new LinearLayout.LayoutParams(MATCH, WRAP));
        return col;
    }

    // ── show / hide ───────────────────────────────────────────────────────────
    private void show(boolean on) {
        if (released || locked) return;
        shown = on;
        controls.animate().cancel();
        if (on) {
            controls.setVisibility(View.VISIBLE);
            controls.animate().alpha(1f).setDuration(160).start();
            bump();
        } else {
            controls.animate().alpha(0f).setDuration(160).withEndAction(new Runnable() {
                @Override public void run() { controls.setVisibility(View.GONE); }
            }).start();
            immersive(a);
        }
    }

    private void bump() {
        ui.removeCallbacks(hide);
        if (e.isPlaying()) ui.postDelayed(hide, 4000);
    }

    private void togglePlay() {
        if (e.isPlaying()) {
            e.pause();
            show(true);
            ui.removeCallbacks(hide);
        } else {
            e.play();
            bump();
        }
    }

    private void skip(int secs) {
        long len = e.duration();
        long t = Math.max(0, e.position() + secs * 1000L);
        if (len > 1000) t = Math.min(len - 1000, t);
        e.seekTo(t);
        timeNow.setText(fmt(t));
        if (len > 0) bar.setProgress((int) (1000L * t / len));
        bump();
    }

    private void setLocked(boolean on) {
        if (on) {
            show(false);
            locked = true;
            showHud(Ic.LOCK, s("Screen locked", "স্ক্রিন লক করা"), 1300);
            showUnlock();
        } else {
            locked = false;
            ui.removeCallbacks(hideUnlock);
            unlockBtn.setVisibility(View.GONE);
            show(true);
        }
    }

    private void showUnlock() {
        unlockBtn.setVisibility(View.VISIBLE);
        unlockBtn.requestFocus();
        ui.removeCallbacks(hideUnlock);
        ui.postDelayed(hideUnlock, 3000);
    }

    private void showHud(int icon, String text, long keepMs) {
        if (released) return;
        hudIcon.setVisibility(icon < 0 ? View.GONE : View.VISIBLE);
        if (icon >= 0) hudIcon.setImageDrawable(new Ic(icon, GOLD));
        hudText.setText(text);
        hud.setVisibility(View.VISIBLE);
        ui.removeCallbacks(hideHud);
        if (keepMs > 0) ui.postDelayed(hideHud, keepMs);
    }

    // ── gestures ──────────────────────────────────────────────────────────────
    private void setupGestures(final View v) {
        final GestureDetector gd = new GestureDetector(a, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDown(MotionEvent ev) {
                mode = 0;
                return true;
            }

            @Override public boolean onScroll(MotionEvent e1, MotionEvent e2, float dX, float dY) {
                if (e1 == null || locked) return false;
                float dx = e2.getX() - e1.getX(), dy = e2.getY() - e1.getY();
                int w = v.getWidth(), h = v.getHeight();
                if (mode == 0) {
                    if (Math.abs(dx) < 30 && Math.abs(dy) < 30) return false;
                    // a swipe that starts at the very top or bottom edge is the system's own gesture
                    if (e1.getY() < dp(24) || e1.getY() > h - dp(24)) return false;
                    if (Math.abs(dx) > Math.abs(dy)) {
                        mode = 1;
                        seekStart = e.position();
                    } else if (e1.getX() > w / 2f) {
                        mode = 2;
                        startLevel = audio.getStreamVolume(AudioManager.STREAM_MUSIC);
                    } else {
                        mode = 3;
                        float b = a.getWindow().getAttributes().screenBrightness;
                        startLevel = b < 0 ? 0.5f : b;
                    }
                }
                if (mode == 1) {
                    // the first half of the screen is fine (3 min), the rest is fast
                    float frac = dx / w;
                    double delta = Math.signum(frac) * (Math.abs(frac) < 0.5 ? Math.abs(frac) * 180_000 : 90_000 + (Math.abs(frac) - 0.5) * 900_000);
                    long len = e.duration() > 1000 ? e.duration() : Long.MAX_VALUE;
                    seekTo = Math.max(0, Math.min(len - 1000, seekStart + (long) delta));
                    long diff = seekTo - seekStart;
                    showHud(diff >= 0 ? Ic.FWD : Ic.REW, fmt(seekTo) + "   " + (diff >= 0 ? "+" : "−") + fmt(Math.abs(diff)), 0);
                } else if (mode == 2) {
                    int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    int vol = Math.round(Math.max(0, Math.min(max, startLevel - dy / h * max * 1.4f)));
                    audio.setStreamVolume(AudioManager.STREAM_MUSIC, vol, 0);
                    showHud(Ic.AUDIO, Math.round(100f * vol / max) + "%", 0);
                } else if (mode == 3) {
                    float b = Math.max(0.02f, Math.min(1f, startLevel - dy / h * 1.4f));
                    WindowManager.LayoutParams lp = a.getWindow().getAttributes();
                    lp.screenBrightness = b;
                    a.getWindow().setAttributes(lp);
                    showHud(Ic.SUN, Math.round(b * 100) + "%", 0);
                }
                return true;
            }

            @Override public boolean onDoubleTap(MotionEvent ev) {
                if (locked) return true;
                float x = ev.getX(), w = v.getWidth();
                if (x < w * 0.35f || x > w * 0.65f) {
                    boolean fwd = x > w * 0.65f;
                    skipSecs += 10;
                    skip(fwd ? 10 : -10);
                    showHud(fwd ? Ic.FWD : Ic.REW, (fwd ? "+" : "−") + skipSecs + " " + s("s", "সে"), 700);
                    ui.removeCallbacks(resetSkip);
                    ui.postDelayed(resetSkip, 800);
                } else togglePlay();
                return true;
            }

            @Override public boolean onSingleTapConfirmed(MotionEvent ev) {
                if (locked) showUnlock();
                else show(!shown);
                return true;
            }
        });
        v.setOnTouchListener(new View.OnTouchListener() {
            @Override public boolean onTouch(View view, MotionEvent ev) {
                boolean handled = gd.onTouchEvent(ev);
                int act = ev.getActionMasked();
                if ((act == MotionEvent.ACTION_UP || act == MotionEvent.ACTION_CANCEL) && mode != 0) {
                    if (mode == 1 && act == MotionEvent.ACTION_UP) e.seekTo(seekTo);
                    ui.removeCallbacks(hideHud);
                    ui.postDelayed(hideHud, 500);
                    mode = 0;
                }
                return handled;
            }
        });
    }

    // ── menus ─────────────────────────────────────────────────────────────────
    private void chooseAudio() {
        final List<Track> list = e.audioTracks();
        if (list.size() <= 1) {
            showHud(Ic.AUDIO, s("This video has only one audio track", "এই ভিডিওতে একটাই অডিও"), 1600);
            return;
        }
        tracks(s("Audio / language", "অডিও / ভাষা"), list);
    }

    private void chooseSubs() {
        final List<Track> list = e.subtitleTracks();
        if (list.size() <= 1) {
            showHud(Ic.SUBS, s("This video has no subtitles", "এই ভিডিওতে সাবটাইটেল নেই"), 1600);
            return;
        }
        tracks(s("Subtitles", "সাবটাইটেল"), list);
    }

    private void tracks(String title, final List<Track> list) {
        List<String> labels = new ArrayList<>();
        int sel = -1;
        for (int i = 0; i < list.size(); i++) {
            labels.add(list.get(i).label == null ? s("Off", "বন্ধ") : list.get(i).label);
            if (list.get(i).on) sel = i;
        }
        openSheet(title, labels, sel, new Pick() {
            @Override public void run(int which) { list.get(which).pick.run(); }
        });
    }

    private void chooseSpeed() {
        final float[] speeds = { 0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f };
        float cur = e.speed();
        List<String> labels = new ArrayList<>();
        int sel = -1;
        for (int i = 0; i < speeds.length; i++) {
            labels.add(fmtSpeed(speeds[i]) + (speeds[i] == 1f ? "  " + s("(normal)", "(স্বাভাবিক)") : ""));
            if (Math.abs(speeds[i] - cur) < 0.01f) sel = i;
        }
        openSheet(s("Playback speed", "স্পিড"), labels, sel, new Pick() {
            @Override public void run(int which) {
                e.setSpeed(speeds[which]);
                speedLabel.setText(fmtSpeed(speeds[which]));
            }
        });
    }

    /** a panel on the right side with one row per choice; the current one has a gold tick */
    private void openSheet(String title, List<String> labels, int selected, final Pick pick) {
        ui.removeCallbacks(hide);
        sheet.removeAllViews();
        View dim = new View(a);
        dim.setBackgroundColor(0x80000000);
        dim.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { closeSheet(); }
        });
        sheet.addView(dim, new FrameLayout.LayoutParams(MATCH, MATCH));

        LinearLayout panel = new LinearLayout(a);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackgroundColor(PANEL);
        panel.setClickable(true); // taps on the panel must not close it
        panel.setPadding(dp(10), dp(18), dp(10), dp(12));
        TextView head = text(title.toUpperCase(Locale.ROOT), 12, true);
        head.setTextColor(GOLD);
        head.setLetterSpacing(0.12f);
        head.setPadding(dp(14), 0, dp(14), dp(10));
        panel.addView(head);
        ScrollView scroll = new ScrollView(a);
        LinearLayout rows = new LinearLayout(a);
        rows.setOrientation(LinearLayout.VERTICAL);
        View first = null;
        for (int i = 0; i < labels.size(); i++) {
            final int which = i;
            boolean on = i == selected;
            LinearLayout row = new LinearLayout(a);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(14), dp(13), dp(14), dp(13));
            ImageView tickIcon = new ImageView(a);
            tickIcon.setImageDrawable(new Ic(Ic.CHECK, GOLD));
            tickIcon.setVisibility(on ? View.VISIBLE : View.INVISIBLE);
            LinearLayout.LayoutParams tl = new LinearLayout.LayoutParams(dp(18), dp(18));
            tl.setMargins(0, 0, dp(12), 0);
            row.addView(tickIcon, tl);
            TextView label = text(labels.get(i), 15, on);
            if (on) label.setTextColor(GOLD);
            row.addView(label, new LinearLayout.LayoutParams(0, WRAP, 1f));
            focusable(row, on ? 0x1FE6B450 : 0x00000000, dp(12), false);
            row.setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) {
                    pick.run(which);
                    closeSheet();
                }
            });
            rows.addView(row, new LinearLayout.LayoutParams(MATCH, WRAP));
            if (on || first == null) first = row;
        }
        scroll.addView(rows);
        panel.addView(scroll, new LinearLayout.LayoutParams(MATCH, 0, 1f));
        sheet.addView(panel, new FrameLayout.LayoutParams(dp(320), MATCH, Gravity.END));
        sheet.setVisibility(View.VISIBLE);
        if (first != null) first.requestFocus();
    }

    private void closeSheet() {
        sheet.setVisibility(View.GONE);
        sheet.removeAllViews();
        bump();
    }

    // ── small builders ────────────────────────────────────────────────────────
    private String s(String en, String bangla) {
        return bn ? bangla : en;
    }

    private int dp(float v) {
        return Math.round(v * d);
    }

    private TextView text(String s, int sp, boolean bold) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTextColor(Color.WHITE);
        t.setTextSize(sp);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private static GradientDrawable round(int color, float radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(radius);
        return g;
    }

    /** remote / keyboard focus shows as a white ring (and a slightly bigger round button) */
    private void focusable(final View v, final int color, final float radius, final boolean oval) {
        v.setFocusable(true);
        v.setClickable(true);
        View.OnFocusChangeListener l = new View.OnFocusChangeListener() {
            @Override public void onFocusChange(View view, boolean has) {
                GradientDrawable g = new GradientDrawable();
                if (oval) g.setShape(GradientDrawable.OVAL);
                else g.setCornerRadius(radius);
                g.setColor(color);
                if (has) g.setStroke(dp(2), Color.WHITE);
                view.setBackground(g);
                view.animate().scaleX(has && oval ? 1.12f : 1f).scaleY(has && oval ? 1.12f : 1f).setDuration(120).start();
            }
        };
        v.setOnFocusChangeListener(l);
        l.onFocusChange(v, false);
    }

    private ImageView iconBtn(int kind, int sizeDp, int bg, int fg, int marginDp, final View.OnClickListener l) {
        ImageView b = new ImageView(a);
        b.setImageDrawable(new Ic(kind, fg));
        int pad = dp(sizeDp * 0.27f);
        b.setPadding(pad, pad, pad, pad);
        focusable(b, bg, 0, true);
        b.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                l.onClick(v);
                bump();
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp));
        lp.setMargins(dp(marginDp), 0, dp(marginDp), 0);
        b.setLayoutParams(lp);
        return b;
    }

    /** a labelled button: icon + text */
    private LinearLayout pill(int kind, String label, int bg, int fg, final View.OnClickListener l) {
        LinearLayout p = new LinearLayout(a);
        p.setGravity(Gravity.CENTER_VERTICAL);
        p.setPadding(dp(13), dp(9), dp(15), dp(9));
        ImageView icon = new ImageView(a);
        icon.setImageDrawable(new Ic(kind, fg));
        LinearLayout.LayoutParams il = new LinearLayout.LayoutParams(dp(18), dp(18));
        il.setMargins(0, 0, dp(7), 0);
        p.addView(icon, il);
        TextView t = text(label, 13, true);
        t.setTextColor(fg);
        p.addView(t);
        focusable(p, bg, dp(22), false);
        p.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                l.onClick(v);
                bump();
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(WRAP, WRAP);
        lp.setMargins(dp(8), 0, 0, 0);
        p.setLayoutParams(lp);
        return p;
    }

    static String fmt(long ms) {
        long sec = Math.max(0, ms / 1000);
        long h = sec / 3600, m = (sec % 3600) / 60, ss = sec % 60;
        return h > 0 ? String.format(Locale.US, "%d:%02d:%02d", h, m, ss) : String.format(Locale.US, "%d:%02d", m, ss);
    }

    private static String fmtSpeed(float sp) {
        return (sp == Math.round(sp) ? String.valueOf((int) sp) : String.valueOf(sp)) + "×";
    }

    /** Line icons drawn on a 24×24 grid, so the player needs no image files. */
    static class Ic extends Drawable {
        static final int BACK = 0, PLAY = 1, PAUSE = 2, REW = 3, FWD = 4, AUDIO = 5, SUBS = 6, SPEED = 7, FIT = 8, LOCK = 9, UNLOCK = 10, SUN = 11, CHECK = 12, NEXT = 13;
        private final int kind;
        private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG), fill = new Paint(Paint.ANTI_ALIAS_FLAG), type = new Paint(Paint.ANTI_ALIAS_FLAG);

        Ic(int kind, int color) {
            this.kind = kind;
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(2f);
            stroke.setStrokeCap(Paint.Cap.ROUND);
            stroke.setStrokeJoin(Paint.Join.ROUND);
            stroke.setColor(color);
            fill.setStyle(Paint.Style.FILL_AND_STROKE);
            fill.setStrokeWidth(1.6f);
            fill.setStrokeJoin(Paint.Join.ROUND);
            fill.setColor(color);
            type.setColor(color);
            type.setTextAlign(Paint.Align.CENTER);
            type.setTextSize(7.2f);
            type.setTypeface(Typeface.DEFAULT_BOLD);
        }

        @Override public void draw(Canvas c) {
            Rect b = getBounds();
            float sc = Math.min(b.width(), b.height()) / 24f;
            c.save();
            c.translate(b.left + (b.width() - 24 * sc) / 2f, b.top + (b.height() - 24 * sc) / 2f);
            c.scale(sc, sc);
            Path p = new Path();
            switch (kind) {
                case BACK:
                    p.moveTo(19, 12); p.lineTo(5, 12);
                    p.moveTo(12, 19); p.lineTo(5, 12); p.lineTo(12, 5);
                    c.drawPath(p, stroke);
                    break;
                case PLAY:
                    p.moveTo(8.5f, 5.5f); p.lineTo(18.5f, 12); p.lineTo(8.5f, 18.5f); p.close();
                    c.drawPath(p, fill);
                    break;
                case PAUSE:
                    c.drawRoundRect(new RectF(6.5f, 5.5f, 10, 18.5f), 0.8f, 0.8f, fill);
                    c.drawRoundRect(new RectF(14, 5.5f, 17.5f, 18.5f), 0.8f, 0.8f, fill);
                    break;
                case REW:
                case FWD:
                    // a round arrow (clockwise for forward, mirrored for back) with "10" inside
                    c.save();
                    if (kind == REW) c.scale(-1, 1, 12, 12);
                    p.addArc(new RectF(4, 5, 20, 21), -50, 320);
                    p.moveTo(11, 2); p.lineTo(14, 5); p.lineTo(11, 8);
                    c.drawPath(p, stroke);
                    c.restore();
                    c.drawText("10", 12, 15.6f, type);
                    break;
                case AUDIO:
                    p.moveTo(11, 5); p.lineTo(6, 9); p.lineTo(3, 9); p.lineTo(3, 15); p.lineTo(6, 15); p.lineTo(11, 19); p.close();
                    p.addArc(new RectF(7.5f, 8, 15.5f, 16), -50, 100);
                    p.addArc(new RectF(4, 4.5f, 19, 19.5f), -50, 100);
                    c.drawPath(p, stroke);
                    break;
                case SUBS:
                    c.drawRoundRect(new RectF(3, 5, 21, 19), 2.5f, 2.5f, stroke);
                    p.moveTo(7, 15); p.lineTo(11, 15);
                    p.moveTo(14.5f, 15); p.lineTo(17, 15);
                    p.moveTo(7, 11); p.lineTo(9.5f, 11);
                    p.moveTo(13, 11); p.lineTo(17, 11);
                    c.drawPath(p, stroke);
                    break;
                case SPEED:
                    p.addArc(new RectF(3, 6, 21, 24), 180, 180);
                    p.moveTo(12, 15); p.lineTo(16, 10);
                    c.drawPath(p, stroke);
                    c.drawCircle(12, 15, 1.2f, fill);
                    break;
                case FIT:
                    p.moveTo(8, 4); p.lineTo(4, 4); p.lineTo(4, 8);
                    p.moveTo(20, 8); p.lineTo(20, 4); p.lineTo(16, 4);
                    p.moveTo(4, 16); p.lineTo(4, 20); p.lineTo(8, 20);
                    p.moveTo(16, 20); p.lineTo(20, 20); p.lineTo(20, 16);
                    c.drawPath(p, stroke);
                    break;
                case LOCK:
                case UNLOCK:
                    c.drawRoundRect(new RectF(5, 11, 19, 21), 2.5f, 2.5f, stroke);
                    p.moveTo(8, 11); p.lineTo(8, 7);
                    p.arcTo(new RectF(8, 3, 16, 11), 180, kind == LOCK ? 180 : 140, false);
                    if (kind == LOCK) p.lineTo(16, 11);
                    c.drawPath(p, stroke);
                    break;
                case SUN:
                    c.drawCircle(12, 12, 4, stroke);
                    for (int i = 0; i < 8; i++) {
                        double ang = Math.PI * i / 4;
                        float cx = (float) Math.cos(ang), sy = (float) Math.sin(ang);
                        c.drawLine(12 + 7 * cx, 12 + 7 * sy, 12 + 9.5f * cx, 12 + 9.5f * sy, stroke);
                    }
                    break;
                case CHECK:
                    p.moveTo(20, 6); p.lineTo(9, 17); p.lineTo(4, 12);
                    c.drawPath(p, stroke);
                    break;
                case NEXT:
                    p.moveTo(6, 5.5f); p.lineTo(15.5f, 12); p.lineTo(6, 18.5f); p.close();
                    c.drawPath(p, fill);
                    c.drawLine(19, 5.5f, 19, 18.5f, stroke);
                    break;
                default:
                    break;
            }
            c.restore();
        }

        @Override public void setAlpha(int alpha) {
            stroke.setAlpha(alpha);
            fill.setAlpha(alpha);
            type.setAlpha(alpha);
        }

        @Override public void setColorFilter(ColorFilter cf) {
            stroke.setColorFilter(cf);
            fill.setColorFilter(cf);
            type.setColorFilter(cf);
        }

        @Override public int getOpacity() {
            return PixelFormat.TRANSLUCENT;
        }
    }
}
