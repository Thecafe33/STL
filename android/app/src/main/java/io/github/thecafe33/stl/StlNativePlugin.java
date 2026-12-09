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
import androidx.activity.result.ActivityResult;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import android.content.ClipData;
import com.getcapacitor.annotation.ActivityCallback;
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
        boolean share;    // ghi vào bộ nhớ tạm để chia sẻ, không đưa vào Thư viện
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
            JSObject o = copyIn(cr, u, dir);
            if (o != null) files.put(o);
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

    /** Chép một file của app khác vào bộ nhớ tạm của STL → {url, name, mime} cho phần web đọc. */
    private JSObject copyIn(ContentResolver cr, Uri u, File dir) {
        try {
            String name = displayName(cr, u);
            String mime = cr.getType(u);
            File dst = new File(dir, (seq++) + "_" + name.replaceAll("[^\\w.\\-]", "_"));
            try (InputStream in = cr.openInputStream(u); OutputStream out = new FileOutputStream(dst)) {
                if (in == null) return null;
                byte[] buf = new byte[1 << 16];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            JSObject o = new JSObject();
            o.put("url", getBridge().getLocalUrl() + "/_capacitor_file_" + dst.getAbsolutePath());
            o.put("name", name);
            o.put("mime", mime == null ? "" : mime);
            return o;
        } catch (Exception e) {
            return null; // bỏ qua file không đọc được
        }
    }

    // ---------- chọn ảnh bằng trình chọn ảnh của hệ thống ----------

    /**
     * Trình chọn ảnh của Android (không cần quyền đọc bộ nhớ; máy cũ tự lùi về trình chọn file).
     * Vào: video (cho chọn cả video), multiple. Ra: { files: [{url, name, mime}] } – rỗng nếu người dùng huỷ.
     */
    @PluginMethod
    public void pick(PluginCall call) {
        boolean video = Boolean.TRUE.equals(call.getBoolean("video", false));
        boolean multi = Boolean.TRUE.equals(call.getBoolean("multiple", false));
        PickVisualMediaRequest req = new PickVisualMediaRequest.Builder()
            .setMediaType(video ? ActivityResultContracts.PickVisualMedia.ImageAndVideo.INSTANCE : ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE)
            .build();
        Intent it = multi
            ? new ActivityResultContracts.PickMultipleVisualMedia().createIntent(getContext(), req)
            : new ActivityResultContracts.PickVisualMedia().createIntent(getContext(), req);
        startActivityForResult(call, it, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        ArrayList<Uri> uris = new ArrayList<>();
        if (data != null && result.getResultCode() == android.app.Activity.RESULT_OK) {
            ClipData clip = data.getClipData();
            if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
            else if (data.getData() != null) uris.add(data.getData());
        }
        final ArrayList<Uri> list = uris;
        // chép ở luồng nền: video lớn có thể mất vài giây
        new Thread(() -> {
            File dir = new File(getContext().getCacheDir(), "picked");
            if (!dir.exists()) dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 600000) f.delete();
            JSArray files = new JSArray();
            ContentResolver cr = getContext().getContentResolver();
            for (Uri u : list) {
                JSObject o = copyIn(cr, u, dir);
                if (o != null) files.put(o);
            }
            JSObject r = new JSObject();
            r.put("files", files);
            call.resolve(r);
        }).start();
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
        if (Boolean.TRUE.equals(call.getBoolean("share", false))) {
            doBegin(call);
            return;
        }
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
            if (Boolean.TRUE.equals(call.getBoolean("share", false))) {
                File dir = new File(getContext().getCacheDir(), "share");
                if (!dir.exists()) dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 3600000) f.delete();
                p.share = true;
                p.file = new File(dir, name.replaceAll("[^\\w.\\-]", "_"));
                p.out = new FileOutputStream(p.file);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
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
            if (p.share) {
                JSObject r = new JSObject();
                r.put("path", p.file.getAbsolutePath());
                call.resolve(r);
                return;
            }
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

    // ---------- chia sẻ ----------

    /** Mở bảng chia sẻ của Android cho các file đã ghi bằng saveBegin({share: true}). Vào: paths[], mime. */
    @PluginMethod
    public void share(PluginCall call) {
        try {
            JSArray paths = call.getArray("paths", new JSArray());
            String mime = call.getString("mime", "image/jpeg");
            ArrayList<Uri> uris = new ArrayList<>();
            File root = new File(getContext().getCacheDir(), "share");
            for (int i = 0; i < paths.length(); i++) {
                File f = new File(paths.getString(i));
                // chỉ chia sẻ file nằm trong thư mục chia sẻ của app
                if (!f.getCanonicalPath().startsWith(root.getCanonicalPath() + File.separator) || !f.exists()) continue;
                uris.add(FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f));
            }
            if (uris.isEmpty()) {
                call.reject("Không có file để chia sẻ");
                return;
            }
            Intent send;
            if (uris.size() == 1) {
                send = new Intent(Intent.ACTION_SEND);
                send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                send.setClipData(ClipData.newRawUri("", uris.get(0)));
            } else {
                send = new Intent(Intent.ACTION_SEND_MULTIPLE);
                send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                ClipData cd = ClipData.newRawUri("", uris.get(0));
                for (int i = 1; i < uris.size(); i++) cd.addItem(new ClipData.Item(uris.get(i)));
                send.setClipData(cd);
            }
            send.setType(mime);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, null);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    // ---------- khác ----------

    /** Thu app xuống nền (như nút Home) – giữ nguyên ảnh đang chỉnh. */
    @PluginMethod
    public void minimize(PluginCall call) {
        getActivity().moveTaskToBack(true);
        call.resolve();
    }
}
