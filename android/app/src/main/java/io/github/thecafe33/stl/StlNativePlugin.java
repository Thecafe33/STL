package io.github.thecafe33.stl;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/**
 * Cầu nối riêng của STL:
 *  - lưu ảnh/video vào Thư viện (Pictures/STL, Movies/STL) – ghi theo từng khúc để video lớn không làm nghẽn cầu nối;
 *  - nhận ảnh/video được chia sẻ hoặc "Mở bằng" từ app khác (chép vào bộ nhớ tạm, trả về đường dẫn web đọc được);
 *  - nút Back: chuyển cho phần web xử lý (đóng camera...), không thoát ngang.
 */
@CapacitorPlugin(
    name = "StlNative",
    permissions = { @Permission(alias = "legacyStorage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }) }
)
public class StlNativePlugin extends Plugin {

    private static class Pending {
        Uri uri;          // Android 10+: mục MediaStore đang ghi (IS_PENDING = 1)
        File file;        // Android 8–9: file thật trong thư mục công khai
        OutputStream out;
        String mime;
    }

    private final Map<String, Pending> pending = new HashMap<>();
    private int seq = 0;
    private JSArray sharedQueue = new JSArray();

    @Override
    public void load() {
        Intent it = getActivity().getIntent();
        if (it != null) collectShared(it, false);
        getActivity()
            .getOnBackPressedDispatcher()
            .addCallback(
                getActivity(),
                new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        notifyListeners("back", new JSObject());
                    }
                }
            );
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        collectShared(intent, true);
    }

    // ---------- ảnh chia sẻ ----------

    private void collectShared(Intent intent, boolean notify) {
        ArrayList<Uri> uris = new ArrayList<>();
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        } else if (Intent.ACTION_VIEW.equals(action) || Intent.ACTION_EDIT.equals(action)) {
            if (intent.getData() != null) uris.add(intent.getData());
        }
        if (uris.isEmpty()) return;
        // đánh dấu đã xử lý để xoay màn hình / mở lại không nạp lại lần nữa
        intent.setAction(Intent.ACTION_MAIN);

        JSArray files = new JSArray();
        File dir = new File(getContext().getCacheDir(), "shared");
        if (!dir.exists()) dir.mkdirs();
        // dọn file chia sẻ của lần trước
        File[] old = dir.listFiles();
        if (old != null && !notify) for (File f : old) f.delete();
        ContentResolver cr = getContext().getContentResolver();
        for (Uri u : uris) {
            try {
                String name = displayName(cr, u);
                String mime = cr.getType(u);
                File dst = new File(dir, (seq++) + "_" + name.replaceAll("[^\\w.\\-]", "_"));
                try (InputStream in = cr.openInputStream(u); OutputStream out = new FileOutputStream(dst)) {
                    if (in == null) continue;
                    byte[] buf = new byte[1 << 16];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                JSObject o = new JSObject();
                o.put("url", getBridge().getLocalUrl() + "/_capacitor_file_" + dst.getAbsolutePath());
                o.put("name", name);
                o.put("mime", mime == null ? "" : mime);
                files.put(o);
            } catch (Exception e) {
                // bỏ qua file không đọc được
            }
        }
        if (files.length() == 0) return;
        if (notify && hasListeners("shared")) {
            JSObject data = new JSObject();
            data.put("files", files);
            notifyListeners("shared", data);
        } else {
            sharedQueue = files;
        }
    }

    private static String displayName(ContentResolver cr, Uri u) {
        String name = null;
        if ("content".equals(u.getScheme())) {
            try (Cursor c = cr.query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) name = c.getString(0);
            } catch (Exception ignored) {}
        }
        if (name == null) name = u.getLastPathSegment();
        if (name == null || name.isEmpty()) name = "anh.jpg";
        int slash = name.lastIndexOf('/');
        return slash >= 0 ? name.substring(slash + 1) : name;
    }

    /** Lấy (một lần) các file được chia sẻ lúc mở app. */
    @PluginMethod
    public void takeShared(PluginCall call) {
        JSObject r = new JSObject();
        r.put("files", sharedQueue);
        sharedQueue = new JSArray();
        call.resolve(r);
    }

    // ---------- lưu vào Thư viện ----------

    @PluginMethod
    public void saveBegin(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("legacyStorage") != PermissionState.GRANTED) {
            requestPermissionForAlias("legacyStorage", call, "permCb");
            return;
        }
        doBegin(call);
    }

    @PermissionCallback
    private void permCb(PluginCall call) {
        if (getPermissionState("legacyStorage") == PermissionState.GRANTED) doBegin(call);
        else call.reject("Chưa cho phép lưu vào bộ nhớ");
    }

    private void doBegin(PluginCall call) {
        String name = call.getString("name", "STL.jpg");
        String mime = call.getString("mime", "image/jpeg");
        boolean video = mime.startsWith("video/");
        try {
            Pending p = new Pending();
            p.mime = mime;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/STL");
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri coll = video
                    ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                p.uri = getContext().getContentResolver().insert(coll, v);
                if (p.uri == null) throw new Exception("Không tạo được mục trong Thư viện");
                p.out = getContext().getContentResolver().openOutputStream(p.uri);
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES), "STL");
                if (!dir.exists()) dir.mkdirs();
                p.file = new File(dir, name);
                p.out = new FileOutputStream(p.file);
            }
            String id = "s" + (seq++);
            pending.put(id, p);
            JSObject r = new JSObject();
            r.put("id", id);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void saveChunk(PluginCall call) {
        Pending p = pending.get(call.getString("id", ""));
        if (p == null) {
            call.reject("Phiên lưu không tồn tại");
            return;
        }
        try {
            p.out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            abort(p);
            pending.remove(call.getString("id", ""));
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void saveEnd(PluginCall call) {
        String id = call.getString("id", "");
        Pending p = pending.remove(id);
        if (p == null) {
            call.reject("Phiên lưu không tồn tại");
            return;
        }
        if (Boolean.TRUE.equals(call.getBoolean("cancel", false))) {
            abort(p);
            call.resolve();
            return;
        }
        try {
            p.out.close();
            if (p.uri != null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContext().getContentResolver().update(p.uri, v, null, null);
            } else if (p.file != null) {
                MediaScannerConnection.scanFile(getContext(), new String[] { p.file.getAbsolutePath() }, new String[] { p.mime }, null);
            }
            call.resolve();
        } catch (Exception e) {
            abort(p);
            call.reject(e.getMessage());
        }
    }

    private void abort(Pending p) {
        try {
            p.out.close();
        } catch (Exception ignored) {}
        try {
            if (p.uri != null) getContext().getContentResolver().delete(p.uri, null, null);
            if (p.file != null) p.file.delete();
        } catch (Exception ignored) {}
    }

    // ---------- khác ----------

    /** Thu app xuống nền (như nút Home) – giữ nguyên ảnh đang chỉnh. */
    @PluginMethod
    public void minimize(PluginCall call) {
        getActivity().moveTaskToBack(true);
        call.resolve();
    }
}
