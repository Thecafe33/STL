package io.github.thecafe33.stl;

import android.content.ContentValues;
import android.content.Context;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.opengl.GLES20;
import android.opengl.GLES30;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.Effect;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.VideoFrameProcessingException;
import androidx.media3.common.util.GlUtil;
import androidx.media3.common.util.Size;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.effect.BaseGlShaderProgram;
import androidx.media3.effect.DefaultVideoFrameProcessor;
import androidx.media3.effect.FrameDropEffect;
import androidx.media3.effect.GlEffect;
import androidx.media3.effect.GlShaderProgram;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultEncoderFactory;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.EditedMediaItemSequence;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import androidx.media3.transformer.VideoEncoderSettings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Xuất video bằng Android (Media3 Transformer): đọc thẳng từ file, giải mã/mã hoá bằng phần cứng, chỉnh màu bằng shader
 * (chép công thức js/gl.js: hình học + chỉnh cơ bản + bộ màu, rồi nắng / độ trong / làm nét), ghi thẳng vào Thư viện.
 * Không giữ cả video trong bộ nhớ. Video HDR được chuyển về màu thường. Tiếng giữ nguyên.
 * Sửa công thức trong gl.js thì sửa cả shader ở đây.
 */
@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "StlVideo")
public class StlVideoPlugin extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());
    private Transformer transformer;
    private PluginCall pending;
    private Runnable poll;
    private boolean cancelled;
    private File outFile;

    /** Thông số chỉnh của một lần xuất (đã đổi sang thang của shader như gl.js). */
    static final class Params {
        int outW, outH;
        float ox, oy, sw, sh, oriW, oriH, theta;
        int k;
        boolean flip;
        float exposure, contrast, highlights, shadows, saturation, temp, clarity, sun, sharpen, intensity;
        byte[] lut;
        int n;
    }

    @PluginMethod
    public void export(PluginCall call) {
        if (transformer != null) {
            call.reject("Đang xuất một video khác");
            return;
        }
        final File src;
        final Params p = new Params();
        final String name;
        try {
            src = new File(call.getString("path", ""));
            // chỉ đọc file trong bộ nhớ tạm của app (file đã chọn / được chia sẻ)
            if (!src.getCanonicalPath().startsWith(getContext().getCacheDir().getCanonicalPath() + File.separator) || !src.exists()) {
                call.reject("Không tìm thấy file video");
                return;
            }
            name = call.getString("name", "STL_" + System.currentTimeMillis() + ".mp4").replaceAll("[^\\w.\\-]", "_");
            p.outW = call.getInt("w", 1080);
            p.outH = call.getInt("h", 1920);
            JSONObject v = call.getObject("view");
            JSONArray o = v.getJSONArray("origin"), s = v.getJSONArray("size"), ori = v.getJSONArray("ori");
            p.ox = (float) o.getDouble(0);
            p.oy = (float) o.getDouble(1);
            p.sw = (float) s.getDouble(0);
            p.sh = (float) s.getDouble(1);
            p.oriW = (float) ori.getDouble(0);
            p.oriH = (float) ori.getDouble(1);
            p.theta = (float) v.optDouble("theta", 0);
            p.k = v.optInt("k", 0);
            p.flip = v.optBoolean("flip", false);
            JSONObject a = call.getObject("adjust", new JSObject());
            p.exposure = (float) (a.optDouble("exposure", 0) / 100 * 2);
            p.contrast = (float) (a.optDouble("contrast", 0) / 100 * 0.5);
            p.highlights = (float) (a.optDouble("highlights", 0) / 100);
            p.shadows = (float) (a.optDouble("shadows", 0) / 100);
            p.saturation = (float) (a.optDouble("saturation", 0) / 100);
            p.temp = (float) (a.optDouble("temperature", 0) / 100);
            p.clarity = (float) (a.optDouble("clarity", 0) / 100);
            p.sun = (float) (a.optDouble("sun", 0) / 100);
            p.sharpen = (float) (a.optDouble("sharpen", 0) / 100 * 1.6);
            p.intensity = call.getFloat("intensity", 0f);
            String lut = call.getString("lut");
            p.n = call.getInt("n", 0);
            p.lut = lut == null ? null : Base64.decode(lut, Base64.DEFAULT);
            if (p.lut == null || p.n < 2 || p.lut.length < p.n * p.n * p.n * 3) {
                p.lut = null;
                p.n = 0;
            }
        } catch (Exception e) {
            call.reject("Thông số xuất lỗi: " + e.getMessage());
            return;
        }
        float fps = frameRate(src);
        int bitrate = fps > 31 ? 16_000_000 : 12_000_000; // như bản web: H.264 1080p 12 Mbps (≤30 hình/giây) · 16 Mbps (60)
        File dir = new File(getContext().getCacheDir(), "share"); // để "Lưu + chia sẻ" dùng luôn file này
        if (!dir.exists()) dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 3600000) f.delete();
        final File out = new File(dir, name);
        if (out.exists()) out.delete();
        pending = call;
        cancelled = false;
        outFile = out;
        main.post(() -> start(src, out, p, fps, bitrate, name));
    }

    private void start(File src, File out, Params p, float fps, int bitrate, String name) {
        try {
            Context ctx = getContext();
            VideoEncoderSettings ves = new VideoEncoderSettings.Builder().setBitrate(bitrate).build();
            DefaultEncoderFactory enc = new DefaultEncoderFactory.Builder(ctx).setRequestedVideoEncoderSettings(ves).setEnableFallback(true).build();
            // SDR: giữ nguyên giá trị màu của video (không đổi đường cong) – giống cách bản web đọc khung hình
            DefaultVideoFrameProcessor.Factory vfp = new DefaultVideoFrameProcessor.Factory.Builder()
                .setSdrWorkingColorSpace(DefaultVideoFrameProcessor.WORKING_COLOR_SPACE_ORIGINAL)
                .build();
            transformer = new Transformer.Builder(ctx)
                .setVideoMimeType(MimeTypes.VIDEO_H264)
                .setEncoderFactory(enc)
                .setVideoFrameProcessorFactory(vfp)
                .addListener(
                    new Transformer.Listener() {
                        @Override
                        public void onCompleted(@NonNull Composition c, @NonNull ExportResult r) {
                            finish(out, name, null);
                        }

                        @Override
                        public void onError(@NonNull Composition c, @NonNull ExportResult r, @NonNull ExportException e) {
                            finish(out, name, e);
                        }
                    }
                )
                .build();
            List<Effect> fx = new ArrayList<>();
            if (fps > 61) fx.add(FrameDropEffect.createDefaultFrameDropEffect(60f));
            fx.add(new StlEffect(p));
            EditedMediaItem item = new EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(src)))
                .setEffects(new Effects(Collections.emptyList(), fx))
                .build();
            Composition comp = new Composition.Builder(new EditedMediaItemSequence(Collections.singletonList(item)))
                .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
                .build();
            transformer.start(comp, out.getAbsolutePath());
            final ProgressHolder ph = new ProgressHolder();
            poll = new Runnable() {
                @Override
                public void run() {
                    if (transformer == null) return;
                    if (transformer.getProgress(ph) == Transformer.PROGRESS_STATE_AVAILABLE) {
                        JSObject d = new JSObject();
                        d.put("p", ph.progress / 100.0);
                        notifyListeners("progress", d);
                    }
                    main.postDelayed(this, 400);
                }
            };
            main.postDelayed(poll, 400);
        } catch (Throwable e) {
            transformer = null;
            PluginCall c = pending;
            pending = null;
            if (c != null) c.reject("Không khởi động được bộ xuất video: " + e.getMessage());
        }
    }

    private void finish(File out, String name, Exception err) {
        if (poll != null) main.removeCallbacks(poll);
        transformer = null;
        final PluginCall call = pending;
        pending = null;
        if (call == null) return;
        if (cancelled) {
            out.delete();
            JSObject r = new JSObject();
            r.put("cancelled", true);
            call.resolve(r);
            return;
        }
        if (err != null) {
            out.delete();
            call.reject("Xuất video lỗi: " + err.getMessage());
            return;
        }
        // chép vào Thư viện ở luồng nền (file lớn)
        new Thread(() -> {
            try {
                JSObject r = new JSObject();
                r.put("path", out.getAbsolutePath());
                r.put("size", out.length());
                boolean saved = false;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Video.Media.DISPLAY_NAME, name);
                    v.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
                    v.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/STL");
                    v.put(MediaStore.Video.Media.IS_PENDING, 1);
                    Uri uri = getContext().getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
                    if (uri != null) {
                        try (InputStream in = new FileInputStream(out); OutputStream os = getContext().getContentResolver().openOutputStream(uri)) {
                            byte[] buf = new byte[1 << 20];
                            int n;
                            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                        }
                        v.clear();
                        v.put(MediaStore.Video.Media.IS_PENDING, 0);
                        getContext().getContentResolver().update(uri, v, null, null);
                        saved = true;
                    }
                }
                if (!saved) r.put("out", getBridge().getLocalUrl() + "/_capacitor_file_" + out.getAbsolutePath());
                r.put("saved", saved);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Lưu video lỗi: " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(() -> {
            if (transformer != null) {
                cancelled = true;
                transformer.cancel(); // không gọi lại listener → tự kết thúc
                if (outFile != null) outFile.delete();
                PluginCall c = pending;
                pending = null;
                if (poll != null) main.removeCallbacks(poll);
                transformer = null;
                if (c != null) {
                    JSObject r = new JSObject();
                    r.put("cancelled", true);
                    c.resolve(r);
                }
            }
            call.resolve();
        });
    }

    private static float frameRate(File f) {
        MediaExtractor ex = new MediaExtractor();
        try {
            ex.setDataSource(f.getAbsolutePath());
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat mf = ex.getTrackFormat(i);
                String mime = mf.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("video/") && mf.containsKey(MediaFormat.KEY_FRAME_RATE)) {
                    try {
                        return mf.getInteger(MediaFormat.KEY_FRAME_RATE);
                    } catch (ClassCastException e) {
                        return mf.getFloat(MediaFormat.KEY_FRAME_RATE);
                    }
                }
            }
        } catch (Exception ignored) {} finally {
            ex.release();
        }
        return 30f;
    }

    // ---------- hiệu ứng màu (OpenGL ES 3) ----------

    static final class StlEffect implements GlEffect {

        final Params p;

        StlEffect(Params p) {
            this.p = p;
        }

        @NonNull
        @Override
        public GlShaderProgram toGlShaderProgram(@NonNull Context context, boolean useHdr) throws VideoFrameProcessingException {
            return new StlShader(p);
        }
    }

    static final class StlShader extends BaseGlShaderProgram {

        static final String VS =
            "#version 300 es\n" +
            "in vec2 aPos; out vec2 vUv;\n" +
            "void main(){ vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); gl_Position = vec4(aPos, 0.0, 1.0); }";

        static final String COMMON =
            "vec3 eotf(vec3 v){ v = max(v, 0.0); return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }\n" +
            "vec3 oetf(vec3 v){ v = clamp(v, 0.0, 1.0); return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }\n";

        // Lượt 1 của gl.js: hình học (xoay 90°, lật, làm thẳng, cắt) + chỉnh cơ bản + bộ màu. Ảnh vào: khung video đã đứng
        // (gốc toạ độ ở dưới-trái như mọi texture của Media3). Bảng màu: ảnh 2D n·n × n như bản camera.
        static final String FS1 =
            "#version 300 es\n" +
            "precision highp float;\n" +
            "in vec2 vUv; out vec4 outColor;\n" +
            "uniform sampler2D uImage, uLut;\n" +
            "uniform vec2 uOrigin, uSize, uOriSize, uTap;\n" +
            "uniform float uTheta, uK, uFlip, uN, uHasLut, uIntensity;\n" +
            "uniform float uExposure, uContrast, uHighlights, uShadows, uSaturation, uTemp;\n" +
            COMMON +
            "vec3 srgbToP3(vec3 l){ return vec3(dot(vec3(0.822462, 0.177538, 0.0), l), dot(vec3(0.033194, 0.966806, 0.0), l), dot(vec3(0.017083, 0.072397, 0.910520), l)); }\n" +
            "float luma(vec3 c){ return dot(c, vec3(0.2290, 0.6917, 0.0793)); }\n" +
            "vec3 lut(vec3 c){ float n = uN; float b = clamp(c.b, 0.0, 1.0) * (n - 1.0); float b0 = floor(b); float b1 = min(b0 + 1.0, n - 1.0);\n" +
            "  float x = clamp(c.r, 0.0, 1.0) * (n - 1.0) + 0.5; float y = (clamp(c.g, 0.0, 1.0) * (n - 1.0) + 0.5) / n;\n" +
            "  vec3 a = texture(uLut, vec2((b0 * n + x) / (n * n), y)).rgb; vec3 d = texture(uLut, vec2((b1 * n + x) / (n * n), y)).rgb;\n" +
            "  return mix(a, d, b - b0); }\n" +
            "vec3 src(vec2 n){ return texture(uImage, vec2(n.x, 1.0 - n.y)).rgb; }\n" +
            "void main(){\n" +
            "  vec2 q = uOrigin + vUv * uSize; float cs = cos(uTheta), sn = sin(uTheta);\n" +
            "  vec2 p = vec2(cs * q.x + sn * q.y, -sn * q.x + cs * q.y) + uOriSize * 0.5;\n" +
            "  vec2 n = p / uOriSize;\n" +
            "  if (n.x < 0.0 || n.y < 0.0 || n.x > 1.0 || n.y > 1.0) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }\n" +
            "  if (uFlip > 0.5) n.x = 1.0 - n.x;\n" +
            "  for (int i = 0; i < 3; i++) { if (float(i) < uK) n = vec2(n.y, 1.0 - n.x); }\n" +
            // thu nhỏ nhiều (4K → 1080p): lấy trung bình 4 điểm để không răng cưa
            "  vec3 c = uTap.x > 0.0 ? 0.25 * (src(n - uTap) + src(n + uTap) + src(n + vec2(uTap.x, -uTap.y)) + src(n + vec2(-uTap.x, uTap.y))) : src(n);\n" +
            "  c = oetf(srgbToP3(eotf(c)));\n" +
            "  vec3 lin = eotf(c) * exp2(uExposure);\n" +
            "  vec3 wb = vec3(1.0 + 0.10 * uTemp, 1.0, 1.0 - 0.10 * uTemp); lin *= wb / luma(wb);\n" +
            "  c = oetf(lin); float L = luma(c); float Ln = L;\n" +
            "  Ln += uHighlights * 0.28 * smoothstep(0.45, 1.0, L) * (uHighlights > 0.0 ? (1.0 - L) * 2.0 : L);\n" +
            "  Ln += uShadows * 0.28 * (1.0 - smoothstep(0.0, 0.55, L)) * (uShadows > 0.0 ? 1.0 : L * 2.0);\n" +
            "  Ln = (Ln - 0.5) * (1.0 + uContrast) + 0.5;\n" +
            "  c *= clamp(Ln, 0.0, 1.2) / max(L, 1e-4);\n" +
            "  float L2 = luma(c); c = clamp(L2 + (c - L2) * (1.0 + uSaturation), 0.0, 1.0);\n" +
            "  if (uHasLut > 0.5 && uIntensity > 0.0) c = mix(c, lut(c), uIntensity);\n" +
            "  outColor = vec4(c, 0.0); }";

        // Lượt 2 của gl.js: nắng · độ trong · làm nét · đổi P3 → sRGB.
        static final String FS2 =
            "#version 300 es\n" +
            "precision highp float;\n" +
            "in vec2 vUv; out vec4 outColor;\n" +
            "uniform sampler2D uTex; uniform vec2 uTexel;\n" +
            "uniform float uSharpen, uClarity, uClarityLod, uSun, uSunLod;\n" +
            COMMON +
            "vec3 p3ToSrgb(vec3 l){ return vec3(dot(vec3(1.224940, -0.224940, 0.0), l), dot(vec3(-0.042057, 1.042057, 0.0), l), dot(vec3(-0.019638, -0.078636, 1.098274), l)); }\n" +
            "void main(){\n" +
            "  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);\n" +
            "  vec4 c4 = textureLod(uTex, uv, 0.0); vec3 c = c4.rgb;\n" +
            "  float sharpZone = 1.0 - smoothstep(0.05, 0.5, c4.a);\n" +
            "  vec3 Yw = vec3(0.2290, 0.6917, 0.0793);\n" +
            "  if (uSun != 0.0) {\n" +
            "    vec2 o = uTexel * exp2(uSunLod);\n" +
            "    float Lb = dot(textureLod(uTex, uv, uSunLod).rgb, Yw) * 0.4\n" +
            "      + (dot(textureLod(uTex, uv + vec2(o.x, 0.0), uSunLod).rgb, Yw) + dot(textureLod(uTex, uv - vec2(o.x, 0.0), uSunLod).rgb, Yw)\n" +
            "       + dot(textureLod(uTex, uv + vec2(0.0, o.y), uSunLod).rgb, Yw) + dot(textureLod(uTex, uv - vec2(0.0, o.y), uSunLod).rgb, Yw)) * 0.15;\n" +
            "    float L = dot(c, Yw);\n" +
            "    float land = smoothstep(0.12, 0.35, Lb) * (1.0 - smoothstep(0.55, 0.75, Lb));\n" +
            "    float sky = smoothstep(0.62, 0.85, Lb);\n" +
            "    float Ln = clamp(L * (1.0 + uSun * (0.55 * land - 0.15 * sky)), 0.0, 1.0);\n" +
            "    c = clamp(c * (Ln / max(L, 1e-4)) * mix(vec3(1.0), vec3(1.02, 1.0, 0.97), max(uSun, 0.0) * land), 0.0, 1.0); }\n" +
            "  if (uClarity != 0.0) {\n" +
            "    vec2 o = uTexel * exp2(uClarityLod);\n" +
            "    vec3 bl = textureLod(uTex, uv, uClarityLod).rgb * 0.4\n" +
            "      + (textureLod(uTex, uv + vec2(o.x, 0.0), uClarityLod).rgb + textureLod(uTex, uv - vec2(o.x, 0.0), uClarityLod).rgb\n" +
            "       + textureLod(uTex, uv + vec2(0.0, o.y), uClarityLod).rgb + textureLod(uTex, uv - vec2(0.0, o.y), uClarityLod).rgb) * 0.15;\n" +
            "    float L = dot(c, Yw), d = L - dot(bl, Yw);\n" +
            "    float hp = (d * uClarity > 0.0) ? 1.0 - 0.75 * smoothstep(0.55, 0.95, L) : 1.0;\n" +
            "    float Ln = clamp(L + sharpZone * uClarity * 1.6 * d * 4.0 * L * (1.0 - L) * hp, 0.0, 1.0);\n" +
            "    c = clamp(c * (Ln / max(L, 1e-4)), 0.0, 1.0); }\n" +
            "  if (uSharpen > 0.0) {\n" +
            "    vec3 b = c * 4.0;\n" +
            "    b += (textureLod(uTex, uv + vec2(uTexel.x, 0.0), 0.0).rgb + textureLod(uTex, uv - vec2(uTexel.x, 0.0), 0.0).rgb\n" +
            "        + textureLod(uTex, uv + vec2(0.0, uTexel.y), 0.0).rgb + textureLod(uTex, uv - vec2(0.0, uTexel.y), 0.0).rgb) * 2.0;\n" +
            "    b += textureLod(uTex, uv + uTexel, 0.0).rgb + textureLod(uTex, uv - uTexel, 0.0).rgb\n" +
            "       + textureLod(uTex, uv + vec2(uTexel.x, -uTexel.y), 0.0).rgb + textureLod(uTex, uv + vec2(-uTexel.x, uTexel.y), 0.0).rgb;\n" +
            "    b /= 16.0;\n" +
            "    float d = dot(c - b, Yw);\n" +
            "    c = clamp(c + sharpZone * uSharpen * d, 0.0, 1.0); }\n" +
            "  outColor = vec4(oetf(p3ToSrgb(eotf(c))), 1.0); }";

        private final Params p;
        private final int prog1, prog2;
        private int midTex, midFbo, lutTex, vbo;
        private final boolean mips;
        private float tapX, tapY;

        StlShader(Params p) throws VideoFrameProcessingException {
            super(/* useHighPrecisionColorComponents= */ false, /* texturePoolCapacity= */ 1);
            this.p = p;
            String ver = GLES20.glGetString(GLES20.GL_VERSION);
            if (ver == null || !ver.contains("OpenGL ES 3")) throw new VideoFrameProcessingException("Cần OpenGL ES 3 (máy báo: " + ver + ")");
            prog1 = link(VS, FS1);
            prog2 = link(VS, FS2);
            mips = p.clarity != 0 || p.sun != 0;
            int[] t = new int[1];
            GLES20.glGenBuffers(1, t, 0);
            vbo = t[0];
            FloatBuffer q = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            q.put(new float[] { -1, -1, 1, -1, -1, 1, 1, 1 }).position(0);
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, vbo);
            GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, 8 * 4, q, GLES20.GL_STATIC_DRAW);
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, 0);
            if (p.lut != null) {
                lutTex = tex(GLES20.GL_LINEAR);
                GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1);
                GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGB, p.n * p.n, p.n, 0, GLES20.GL_RGB, GLES20.GL_UNSIGNED_BYTE, ByteBuffer.wrap(p.lut));
            }
        }

        @NonNull
        @Override
        public Size configure(int inputWidth, int inputHeight) throws VideoFrameProcessingException {
            if (midTex == 0) {
                midTex = tex(mips ? GLES20.GL_LINEAR_MIPMAP_LINEAR : GLES20.GL_LINEAR);
                GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, p.outW, p.outH, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
                int[] f = new int[1];
                GLES20.glGenFramebuffers(1, f, 0);
                midFbo = f[0];
                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, midFbo);
                GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, midTex, 0);
                if (GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER) != GLES20.GL_FRAMEBUFFER_COMPLETE) throw new VideoFrameProcessingException("Không tạo được bộ đệm khung");
            }
            // khoảng cách 4 điểm lấy mẫu khi thu nhỏ (theo trục của texture vào)
            float fx = p.sw / p.outW / p.oriW, fy = p.sh / p.outH / p.oriH;
            if (p.k % 2 == 1) {
                float t = fx;
                fx = fy;
                fy = t;
            }
            boolean down = Math.max(fx * inputWidth, fy * inputHeight) > 1.5f;
            tapX = down ? 0.25f * fx : 0f;
            tapY = down ? 0.25f * fy : 0f;
            return new Size(p.outW, p.outH);
        }

        @Override
        public void drawFrame(int inputTexId, long presentationTimeUs) throws VideoFrameProcessingException {
            try {
                int[] fb = new int[1];
                GLES20.glGetIntegerv(GLES20.GL_FRAMEBUFFER_BINDING, fb, 0);
                GLES30.glBindVertexArray(0);
                GLES20.glDisable(GLES20.GL_BLEND);
                // lượt 1 → texture trung gian
                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, midFbo);
                GLES20.glViewport(0, 0, p.outW, p.outH);
                GLES20.glUseProgram(prog1);
                GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, inputTexId);
                u1i(prog1, "uImage", 0);
                GLES20.glActiveTexture(GLES20.GL_TEXTURE1);
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTex);
                u1i(prog1, "uLut", 1);
                GLES20.glUniform2f(loc(prog1, "uOrigin"), p.ox, p.oy);
                GLES20.glUniform2f(loc(prog1, "uSize"), p.sw, p.sh);
                GLES20.glUniform2f(loc(prog1, "uOriSize"), p.oriW, p.oriH);
                GLES20.glUniform2f(loc(prog1, "uTap"), tapX, tapY);
                u1f(prog1, "uTheta", p.theta);
                u1f(prog1, "uK", p.k);
                u1f(prog1, "uFlip", p.flip ? 1f : 0f);
                u1f(prog1, "uN", Math.max(2, p.n));
                u1f(prog1, "uHasLut", p.lut != null ? 1f : 0f);
                u1f(prog1, "uIntensity", p.intensity);
                u1f(prog1, "uExposure", p.exposure);
                u1f(prog1, "uContrast", p.contrast);
                u1f(prog1, "uHighlights", p.highlights);
                u1f(prog1, "uShadows", p.shadows);
                u1f(prog1, "uSaturation", p.saturation);
                u1f(prog1, "uTemp", p.temp);
                quad(prog1);
                if (mips) {
                    GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
                    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, midTex);
                    GLES20.glGenerateMipmap(GLES20.GL_TEXTURE_2D);
                }
                // lượt 2 → khung ra của Media3
                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fb[0]);
                GLES20.glViewport(0, 0, p.outW, p.outH);
                GLES20.glUseProgram(prog2);
                GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, midTex);
                u1i(prog2, "uTex", 0);
                GLES20.glUniform2f(loc(prog2, "uTexel"), 1f / p.outW, 1f / p.outH);
                float m = Math.min(p.outW, p.outH);
                u1f(prog2, "uSharpen", p.sharpen);
                u1f(prog2, "uClarity", p.clarity);
                u1f(prog2, "uClarityLod", (float) Math.max(0, Math.log(0.02 * m * 1.5) / Math.log(2)));
                u1f(prog2, "uSun", p.sun);
                u1f(prog2, "uSunLod", (float) Math.max(0, Math.log(0.08 * m * 1.5) / Math.log(2)));
                quad(prog2);
                GlUtil.checkGlError();
            } catch (GlUtil.GlException e) {
                throw new VideoFrameProcessingException(e, presentationTimeUs);
            }
        }

        @Override
        public void release() throws VideoFrameProcessingException {
            super.release();
            GLES20.glDeleteProgram(prog1);
            GLES20.glDeleteProgram(prog2);
            int[] t = { midTex, lutTex };
            GLES20.glDeleteTextures(2, t, 0);
            GLES20.glDeleteFramebuffers(1, new int[] { midFbo }, 0);
            GLES20.glDeleteBuffers(1, new int[] { vbo }, 0);
        }

        private void quad(int prog) {
            int a = GLES20.glGetAttribLocation(prog, "aPos");
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, vbo);
            GLES20.glEnableVertexAttribArray(a);
            GLES20.glVertexAttribPointer(a, 2, GLES20.GL_FLOAT, false, 0, 0);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
            GLES20.glDisableVertexAttribArray(a);
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, 0);
        }

        private static int loc(int prog, String n) {
            return GLES20.glGetUniformLocation(prog, n);
        }

        private static void u1f(int prog, String n, float v) {
            GLES20.glUniform1f(loc(prog, n), v);
        }

        private static void u1i(int prog, String n, int v) {
            GLES20.glUniform1i(loc(prog, n), v);
        }

        private static int tex(int minFilter) {
            int[] t = new int[1];
            GLES20.glGenTextures(1, t, 0);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, t[0]);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, minFilter);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
            return t[0];
        }

        private static int link(String vs, String fs) throws VideoFrameProcessingException {
            int v = shader(GLES20.GL_VERTEX_SHADER, vs), f = shader(GLES20.GL_FRAGMENT_SHADER, fs);
            int p = GLES20.glCreateProgram();
            GLES20.glAttachShader(p, v);
            GLES20.glAttachShader(p, f);
            GLES20.glLinkProgram(p);
            int[] ok = new int[1];
            GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0);
            if (ok[0] == 0) throw new VideoFrameProcessingException("Lỗi shader video: " + GLES20.glGetProgramInfoLog(p));
            return p;
        }

        private static int shader(int type, String src) throws VideoFrameProcessingException {
            int s = GLES20.glCreateShader(type);
            GLES20.glShaderSource(s, src);
            GLES20.glCompileShader(s);
            int[] ok = new int[1];
            GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0);
            if (ok[0] == 0) throw new VideoFrameProcessingException("Lỗi shader video: " + GLES20.glGetShaderInfoLog(s));
            return s;
        }
    }
}
