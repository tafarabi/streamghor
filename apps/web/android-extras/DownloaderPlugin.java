package net.streamghor.app;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.util.HashSet;

/**
 * Offline downloads. The work is done by DownloadService (the app's own background downloader);
 * this is the door the web side talks through. Downloads started by an older version ran in
 * Android's system downloader: those are only cleaned up here.
 */
@CapacitorPlugin(name = "Downloader")
public class DownloaderPlugin extends Plugin {
    private static final String NOTIFY = "android.permission.POST_NOTIFICATIONS";

    private DownloadManager dm() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }

    private void wake() {
        try {
            ContextCompat.startForegroundService(getContext(), new Intent(getContext(), DownloadService.class));
        } catch (Exception ignored) { } // not allowed right now (app not on screen): the next query tries again
    }

    @PluginMethod
    public void start(PluginCall call) {
        String url = call.getString("url");
        String name = call.getString("name");
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
            call.reject("Invalid url");
            return;
        }
        // the app picks the file name; never a path
        if (name == null || !name.matches("[A-Za-z0-9._-]{1,80}") || name.startsWith(".")) {
            call.reject("Invalid name");
            return;
        }
        // Android 13+: ask once so the progress shows in the notification bar; the download runs either way
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(), NOTIFY) != PackageManager.PERMISSION_GRANTED)
            ActivityCompat.requestPermissions(getActivity(), new String[] {NOTIFY}, 4711);
        JSObject ret = new JSObject();
        ret.put("id", DownloadService.add(getContext(), url, name, call.getString("title", name)));
        wake();
        call.resolve(ret);
    }

    /** state of the given downloads; one that is no longer known is simply left out */
    @PluginMethod
    public void query(PluginCall call) {
        JSArray ids = call.getArray("ids", new JSArray());
        HashSet<Long> wanted = new HashSet<>();
        for (int i = 0; i < ids.length(); i++) wanted.add(ids.optLong(i, -1));
        JSArray out = new JSArray();
        for (DownloadService.Job j : DownloadService.all(getContext())) {
            if (!wanted.contains(j.id)) continue;
            JSObject o = new JSObject();
            o.put("id", j.id);
            o.put("status", DownloadService.WORDS[j.status]);
            o.put("reason", j.reason);
            o.put("got", j.got);
            o.put("size", j.size);
            o.put("uri", j.status == DownloadService.DONE ? Uri.fromFile(DownloadService.file(getContext(), j.name)).toString() : null);
            out.put(o);
        }
        // the app was closed mid-download and is open again: pick the work back up
        if (DownloadService.idleWork(getContext())) wake();
        JSObject ret = new JSObject();
        ret.put("items", out);
        call.resolve(ret);
    }

    /** cancels and deletes every download that is not in `keep` (ones the list lost track of) */
    @PluginMethod
    public void prune(PluginCall call) {
        JSArray keep = call.getArray("keep", new JSArray());
        HashSet<Long> wanted = new HashSet<>();
        for (int i = 0; i < keep.length(); i++) wanted.add(keep.optLong(i, -1));
        int removed = 0;
        for (DownloadService.Job j : DownloadService.all(getContext()))
            if (!wanted.contains(j.id) && DownloadService.cancel(getContext(), j.id)) removed++;
        // the old system downloader: stop whatever it still runs; a finished file is kept while the list has it
        Cursor c = null;
        try {
            c = dm().query(new DownloadManager.Query());
            while (c != null && c.moveToNext()) {
                long id = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
                boolean done = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL;
                if (!done || !wanted.contains(id)) removed += dm().remove(id);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        JSObject ret = new JSObject();
        ret.put("removed", removed);
        call.resolve(ret);
    }

    /** cancels a running download and deletes its file; `path` removes a file an older version saved inside the app */
    @PluginMethod
    public void remove(PluginCall call) {
        // not call.getLong(): a small number arrives from JavaScript as an Integer and that returns null
        JSObject data = call.getData();
        if (data.has("id") && !data.isNull("id")) {
            long id = data.optLong("id");
            // not ours: a file the old system downloader saved
            if (!DownloadService.cancel(getContext(), id)) {
                try {
                    dm().remove(id);
                } catch (Exception ignored) { }
            }
        }
        String path = call.getString("path");
        if (path != null) {
            try {
                File root = getContext().getFilesDir().getCanonicalFile();
                File f = new File(root, path).getCanonicalFile();
                if (f.getPath().startsWith(root.getPath() + File.separator)) f.delete();
            } catch (Exception ignored) { }
        }
        call.resolve();
    }
}
