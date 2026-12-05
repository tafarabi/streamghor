package net.streamghor.app;

import android.app.DownloadManager;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

/**
 * Offline downloads through Android's own download service: it keeps going when the app is in the
 * background or closed, retries after a network drop and shows progress in the notification bar.
 * Files land in this app's own folder on shared storage (no permission needed, removed on uninstall).
 */
@CapacitorPlugin(name = "Downloader")
public class DownloaderPlugin extends Plugin {
    private DownloadManager dm() {
        return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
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
        try {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setTitle(call.getString("title", name));
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
            r.setDestinationInExternalFilesDir(getContext(), null, "downloads/" + name);
            r.setAllowedOverMetered(true);
            r.setAllowedOverRoaming(true);
            JSObject ret = new JSObject();
            ret.put("id", dm().enqueue(r));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not start the download: " + e.getMessage(), e);
        }
    }

    /** state of the given downloads; one that the system no longer knows is simply left out */
    @PluginMethod
    public void query(PluginCall call) {
        JSArray ids = call.getArray("ids", new JSArray());
        JSArray out = new JSArray();
        long[] wanted = new long[ids.length()];
        for (int i = 0; i < wanted.length; i++) wanted[i] = ids.optLong(i, -1);
        if (wanted.length > 0) {
            Cursor c = null;
            try {
                c = dm().query(new DownloadManager.Query().setFilterById(wanted));
                while (c != null && c.moveToNext()) {
                    int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    JSObject o = new JSObject();
                    o.put("id", c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)));
                    o.put("status", st == DownloadManager.STATUS_SUCCESSFUL ? "done" : st == DownloadManager.STATUS_FAILED ? "error" : st == DownloadManager.STATUS_PAUSED ? "waiting" : "downloading");
                    o.put("reason", c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)));
                    o.put("got", c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)));
                    o.put("size", c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)));
                    o.put("uri", c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI)));
                    out.put(o);
                }
            } catch (Exception e) {
                call.reject("Could not read the downloads: " + e.getMessage(), e);
                return;
            } finally {
                if (c != null) c.close();
            }
        }
        JSObject ret = new JSObject();
        ret.put("items", out);
        call.resolve(ret);
    }

    /** cancels and deletes every download of this app that is not in `keep` (ones the list lost track of) */
    @PluginMethod
    public void prune(PluginCall call) {
        JSArray keep = call.getArray("keep", new JSArray());
        java.util.HashSet<Long> wanted = new java.util.HashSet<>();
        for (int i = 0; i < keep.length(); i++) wanted.add(keep.optLong(i, -1));
        int removed = 0;
        Cursor c = null;
        try {
            c = dm().query(new DownloadManager.Query());
            while (c != null && c.moveToNext()) {
                long id = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
                if (!wanted.contains(id)) removed += dm().remove(id);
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
        if (data.has("id") && !data.isNull("id")) dm().remove(data.optLong("id"));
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
