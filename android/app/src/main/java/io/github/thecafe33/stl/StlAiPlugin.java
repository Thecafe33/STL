package io.github.thecafe33.stl;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.MappedByteBuffer;
import java.nio.channels.FileChannel;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.tensorflow.lite.Interpreter;
import org.tensorflow.lite.gpu.CompatibilityList;
import org.tensorflow.lite.gpu.GpuDelegate;
import org.tensorflow.lite.gpu.GpuDelegateFactory;

/**
 * Chạy mô hình AI bằng LiteRT ngay trên máy (GPU Adreno qua OpenCL; máy không hỗ trợ thì CPU nhiều luồng + XNNPACK).
 * Web gửi ảnh đã thu về đúng cỡ đầu vào (RGB 8-bit, base64), Android chuẩn hoá + suy luận rồi trả tensor đầu ra.
 * Mọi bước trước/sau (làm mượt viền, chuẩn hoá độ sâu…) vẫn ở phía web để kết quả giống hệt bản web.
 *
 *   seg   selfie_multiclass.tflite   256×256×3, x/127.5−1      → float32 256×256×6 (logit, web tự softmax)
 *   depth depth_v2s_fp16.tflite      518×518×3, (x/255−mean)/std → float32 518×518
 *   up    upscale_x4v3_t256.tflite   256×256×3, x/255          → RGB 8-bit 1024×1024×3
 *
 * Mô hình KHÔNG nằm trong APK: chỉ tải về (thư mục riêng của app) khi người dùng bấm cài mô-đun AI.
 */
@CapacitorPlugin(name = "StlAi")
public class StlAiPlugin extends Plugin {
    private static final String TAG = "StlAi";
    private static final String REMOTE = "https://thecafe33.github.io/STL/ai/";

    private static final class Spec {
        final String file; final int n; final int outLen; final boolean outU8; final boolean fp16ok;
        Spec(String file, int n, int outLen, boolean outU8, boolean fp16ok) {
            this.file = file; this.n = n; this.outLen = outLen; this.outU8 = outU8; this.fp16ok = fp16ok;
        }
    }
    private static final Map<String, Spec> SPECS = new HashMap<>();
    static {
        SPECS.put("seg", new Spec("selfie_multiclass.tflite", 256, 256 * 256 * 6, false, true));
        // độ sâu (ViT): giữ float32 trên GPU cho chắc – LayerNorm ở fp16 dễ tràn số
        SPECS.put("depth", new Spec("depth_v2s_fp16.tflite", 518, 518 * 518, false, false));
        SPECS.put("up", new Spec("upscale_x4v3_t256.tflite", 256, 1024 * 1024 * 3, true, true));
    }
    private static final float[] MEAN = {0.485f, 0.456f, 0.406f}, STD = {0.229f, 0.224f, 0.225f};

    private static final class Loaded { Interpreter it; GpuDelegate gpu; ByteBuffer in, out; }
    private final Map<String, Loaded> loaded = new HashMap<>();
    private final Map<String, Boolean> cpuOnly = new HashMap<>();
    /** Một luồng riêng cho mọi lần suy luận (GPU delegate gắn với luồng tạo ra nó). */
    private final ExecutorService ai = Executors.newSingleThreadExecutor();
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable idle = () -> ai.execute(this::closeAll);
    private Boolean gpuOk;

    private File dir() { File d = new File(getContext().getFilesDir(), "ai"); d.mkdirs(); return d; }
    private File fileOf(Spec s) { return new File(dir(), s.file); }

    private boolean gpuSupported() {
        if (gpuOk == null) {
            try (CompatibilityList cl = new CompatibilityList()) { gpuOk = cl.isDelegateSupportedOnThisDevice(); }
            catch (Throwable t) { gpuOk = false; }
        }
        return gpuOk;
    }

    @PluginMethod
    public void status(PluginCall call) {
        ai.execute(() -> {
            JSObject r = new JSObject();
            for (Map.Entry<String, Spec> e : SPECS.entrySet()) r.put(e.getKey(), fileOf(e.getValue()).isFile());
            r.put("gpu", gpuSupported());
            call.resolve(r);
        });
    }

    /** Tải một mô hình về thư mục riêng của app (chỉ từ trang STL), báo tiến độ qua sự kiện "progress". */
    @PluginMethod
    public void download(PluginCall call) {
        String model = call.getString("model", "");
        Spec s = SPECS.get(model);
        if (s == null) { call.reject("Mô hình không hợp lệ"); return; }
        net.execute(() -> {
            File dst = fileOf(s), part = new File(dst.getPath() + ".part");
            if (dst.isFile()) { call.resolve(); return; }
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(REMOTE + s.file).openConnection();
                c.setConnectTimeout(20000); c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                long total = c.getContentLengthLong(), got = 0, last = 0;
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[1 << 16];
                    for (int k; (k = in.read(buf)) > 0; ) {
                        out.write(buf, 0, k); got += k;
                        long now = SystemClock.uptimeMillis();
                        if (total > 0 && now - last > 200) {
                            last = now;
                            JSObject p = new JSObject(); p.put("model", model); p.put("p", (double) got / total);
                            notifyListeners("progress", p);
                        }
                    }
                }
                if (total > 0 && got != total) throw new Exception("Tải chưa đủ");
                if (!part.renameTo(dst)) throw new Exception("Không lưu được");
                call.resolve();
            } catch (Exception e) {
                part.delete();
                call.reject("Không tải được " + s.file + ": " + e.getMessage());
            } finally { if (c != null) c.disconnect(); }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        ai.execute(() -> {
            closeAll();
            String only = call.getString("model");
            for (Map.Entry<String, Spec> e : SPECS.entrySet())
                if (only == null || only.equals(e.getKey())) fileOf(e.getValue()).delete();
            call.resolve();
        });
    }

    /** Suy luận: {model, data: base64 RGB 8-bit n×n×3} → {data: base64 tensor đầu ra, backend, ms}. */
    @PluginMethod
    public void run(PluginCall call) {
        String model = call.getString("model", "");
        String data = call.getString("data");
        Spec s = SPECS.get(model);
        if (s == null || data == null) { call.reject("Thiếu dữ liệu"); return; }
        main.removeCallbacks(idle);
        ai.execute(() -> {
            try {
                byte[] rgb = Base64.decode(data, Base64.DEFAULT);
                if (rgb.length != s.n * s.n * 3) throw new Exception("Sai cỡ đầu vào");
                long t0 = SystemClock.uptimeMillis();
                Loaded L = load(model, s);
                boolean gpu = L.gpu != null;
                byte[] out = infer(L, s, rgb);
                if (out == null && gpu) {
                    // GPU cho ra số hỏng (NaN/∞) → chạy lại trên CPU và nhớ cho các lần sau
                    Log.w(TAG, model + ": GPU cho kết quả hỏng, chuyển CPU");
                    cpuOnly.put(model, true); close(model);
                    L = load(model, s); gpu = false;
                    out = infer(L, s, rgb);
                }
                if (out == null) throw new Exception("Kết quả AI không hợp lệ");
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(out, Base64.NO_WRAP));
                r.put("backend", gpu ? "gpu" : "cpu");
                r.put("ms", SystemClock.uptimeMillis() - t0);
                call.resolve(r);
            } catch (OutOfMemoryError e) {
                closeAll(); call.reject("Không đủ bộ nhớ để chạy AI");
            } catch (Throwable e) {
                Log.e(TAG, "run " + model, e);
                call.reject(String.valueOf(e.getMessage()));
            } finally {
                main.removeCallbacks(idle);
                main.postDelayed(idle, 90_000);   // nhả GPU/bộ nhớ khi lâu không dùng
            }
        });
    }

    @PluginMethod
    public void release(PluginCall call) { ai.execute(() -> { closeAll(); call.resolve(); }); }

    private Loaded load(String model, Spec s) throws Exception {
        Loaded L = loaded.get(model);
        if (L != null) return L;
        File f = fileOf(s);
        if (!f.isFile()) throw new Exception("Chưa tải mô hình " + s.file);
        MappedByteBuffer buf;
        try (FileInputStream fis = new FileInputStream(f); FileChannel ch = fis.getChannel()) {
            buf = ch.map(FileChannel.MapMode.READ_ONLY, 0, ch.size());
        }
        L = new Loaded();
        if (gpuSupported() && !Boolean.TRUE.equals(cpuOnly.get(model))) {
            GpuDelegate g = null;
            try {
                GpuDelegateFactory.Options go = new GpuDelegateFactory.Options();
                go.setPrecisionLossAllowed(s.fp16ok);
                go.setInferencePreference(GpuDelegateFactory.Options.INFERENCE_PREFERENCE_SUSTAINED_SPEED);
                // lưu bản đã biên dịch cho GPU: lần sau mở nhanh hơn nhiều
                File cache = new File(getContext().getCacheDir(), "ai-gpu"); cache.mkdirs();
                go.setSerializationParams(cache.getPath(), s.file.replaceAll("[^A-Za-z0-9]", "_") + "_" + f.length() + (s.fp16ok ? "h" : "f"));
                g = new GpuDelegate(go);
                Interpreter.Options o = new Interpreter.Options().addDelegate(g);
                L.it = new Interpreter(buf, o); L.gpu = g;
            } catch (Throwable t) {
                Log.w(TAG, model + ": không dùng được GPU, chạy CPU", t);
                if (g != null) try { g.close(); } catch (Throwable ignore) { }
                L.it = null; L.gpu = null; cpuOnly.put(model, true);
            }
        }
        if (L.it == null) {
            Interpreter.Options o = new Interpreter.Options();
            o.setNumThreads(Math.max(2, Math.min(6, Runtime.getRuntime().availableProcessors() - 2)));
            o.setUseXNNPACK(true);
            L.it = new Interpreter(buf, o);
        }
        L.in = ByteBuffer.allocateDirect(s.n * s.n * 3 * 4).order(ByteOrder.nativeOrder());
        L.out = ByteBuffer.allocateDirect(s.outLen * 4).order(ByteOrder.nativeOrder());
        loaded.put(model, L);
        return L;
    }

    /** Trả về null nếu đầu ra có NaN/∞. */
    private byte[] infer(Loaded L, Spec s, byte[] rgb) {
        FloatBuffer fin = L.in.asFloatBuffer();
        int px = s.n * s.n;
        switch (s.file.charAt(0)) {
            case 's':   // seg: [-1, 1]
                for (int i = 0; i < px * 3; i++) fin.put(i, (rgb[i] & 255) / 127.5f - 1f);
                break;
            case 'd':   // độ sâu: chuẩn hoá ImageNet
                for (int i = 0; i < px; i++) for (int c = 0; c < 3; c++)
                    fin.put(3 * i + c, ((rgb[3 * i + c] & 255) / 255f - MEAN[c]) / STD[c]);
                break;
            default:    // phóng to: [0, 1]
                for (int i = 0; i < px * 3; i++) fin.put(i, (rgb[i] & 255) / 255f);
        }
        L.in.rewind(); L.out.rewind();
        L.it.run(L.in, L.out);
        L.out.rewind();
        FloatBuffer fo = L.out.asFloatBuffer();
        if (s.outU8) {
            byte[] o = new byte[s.outLen];
            for (int i = 0; i < s.outLen; i++) {
                float v = fo.get(i);
                if (Float.isNaN(v) || Float.isInfinite(v)) return null;
                o[i] = (byte) Math.max(0, Math.min(255, (int) (v * 255f + 0.5f)));
            }
            return o;
        }
        for (int i = 0; i < s.outLen; i += 97) {
            float v = fo.get(i);
            if (Float.isNaN(v) || Float.isInfinite(v)) return null;
        }
        byte[] o = new byte[s.outLen * 4];
        ByteBuffer.wrap(o).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().put(fo);
        return o;
    }

    private void close(String model) {
        Loaded L = loaded.remove(model);
        if (L == null) return;
        try { L.it.close(); } catch (Throwable ignore) { }
        if (L.gpu != null) try { L.gpu.close(); } catch (Throwable ignore) { }
    }

    private void closeAll() { for (String k : loaded.keySet().toArray(new String[0])) close(k); }

    @Override
    protected void handleOnDestroy() {
        ai.execute(this::closeAll);
        ai.shutdown(); net.shutdown();
    }
}
