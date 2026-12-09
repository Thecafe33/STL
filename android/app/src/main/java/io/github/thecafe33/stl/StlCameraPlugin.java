package io.github.thecafe33.stl;

import android.Manifest;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.os.Build;
import android.util.Base64;
import android.util.Range;
import android.util.Rational;
import android.util.Size;
import android.util.SizeF;
import android.view.Surface;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ExposureState;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.Preview;
import androidx.camera.core.SurfaceOrientedMeteringPointFactory;
import androidx.camera.core.SurfaceRequest;
import androidx.camera.core.ZoomState;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.LifecycleOwner;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * Camera thuần Android cho STL (CameraX).
 *
 * Khung xem: vẽ bằng OpenGL ES trên một GLSurfaceView nằm SAU WebView (WebView trong suốt chỗ khung ảnh),
 * nên giao diện camera của phần web vẫn nằm trên. Màu (bộ màu + sáng + nhiệt độ + độ đậm...) do phần web "nướng"
 * thành một LUT 3D nhỏ rồi gửi xuống; GPU áp LUT cho từng khung hình – hình mượt như camera của máy.
 * Chụp: ImageCapture lấy ảnh đủ độ phân giải, ghi ra file tạm; phần web đọc về và xử lý giống hệt bản web.
 * Khung hình nhỏ (đo sáng tự động, AI so dáng) lấy từ ImageAnalysis khi phần web cần.
 */
@CapacitorPlugin(name = "StlCamera", permissions = { @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }) })
public class StlCameraPlugin extends Plugin {

    private ProcessCameraProvider provider;
    private Camera camera;
    private Preview preview;
    private ImageCapture capture;
    private ImageAnalysis analysis;
    private ExecutorService worker;
    private boolean front = false;

    private GLSurfaceView glView;
    private CamRenderer renderer;
    private SurfaceRequest pendingRequest;

    // khung hình nhỏ mới nhất cho phần web (đã xoay đứng)
    private final Object frameLock = new Object();
    private Bitmap latest;
    private volatile long wantFramesUntil = 0;
    private long lastFrameAt = 0;

    // ---------- mở / đóng ----------

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "camPerm");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    private void camPerm(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) doStart(call);
        else call.reject("Chưa cho phép dùng camera", "denied");
    }

    private void doStart(PluginCall call) {
        front = "user".equals(call.getString("facing", "environment"));
        getActivity()
            .runOnUiThread(() -> {
                try {
                    ensureView();
                    ListenableFuture<ProcessCameraProvider> f = ProcessCameraProvider.getInstance(getContext());
                    f.addListener(
                        () -> {
                            try {
                                provider = f.get();
                                bind();
                                call.resolve(state());
                            } catch (Exception e) {
                                call.reject("Không mở được camera: " + e.getMessage());
                            }
                        },
                        ContextCompat.getMainExecutor(getContext())
                    );
                } catch (Exception e) {
                    call.reject("Không mở được camera: " + e.getMessage());
                }
            });
    }

    private int displayRotation() {
        WebView wv = getBridge().getWebView();
        return wv.getDisplay() != null ? wv.getDisplay().getRotation() : Surface.ROTATION_0;
    }

    private void bind() {
        provider.unbindAll();
        int rot = displayRotation();
        ResolutionSelector ratio43 = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .build();
        preview = new Preview.Builder().setResolutionSelector(ratio43).setTargetRotation(rot).build();
        capture = new ImageCapture.Builder()
            .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
            .setJpegQuality(95)
            .setResolutionSelector(ratio43)
            .setTargetRotation(rot)
            .build();
        analysis = new ImageAnalysis.Builder()
            .setResolutionSelector(
                new ResolutionSelector.Builder()
                    .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                    .setResolutionStrategy(
                        new ResolutionStrategy(new Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)
                    )
                    .build()
            )
            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .setTargetRotation(rot)
            .build();
        if (worker == null) worker = Executors.newSingleThreadExecutor();
        analysis.setAnalyzer(worker, this::analyze);
        preview.setSurfaceProvider(ContextCompat.getMainExecutor(getContext()), this::onSurfaceRequest);
        CameraSelector sel = front ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA;
        try {
            camera = provider.bindToLifecycle((LifecycleOwner) getActivity(), sel, preview, capture, analysis);
        } catch (Exception e) {
            // máy yếu không chạy được 3 luồng cùng lúc: bỏ luồng phân tích (mất đo sáng tự động / AI so dáng)
            provider.unbindAll();
            analysis = null;
            camera = provider.bindToLifecycle((LifecycleOwner) getActivity(), sel, preview, capture);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity()
            .runOnUiThread(() -> {
                if (provider != null) provider.unbindAll();
                camera = null;
                preview = null;
                capture = null;
                analysis = null;
                removeView();
                synchronized (frameLock) {
                    latest = null;
                }
                call.resolve();
            });
    }

    private JSObject state() {
        JSObject r = new JSObject();
        if (camera == null) return r;
        ZoomState z = camera.getCameraInfo().getZoomState().getValue();
        if (z != null) {
            r.put("zoomMin", z.getMinZoomRatio());
            r.put("zoomMax", z.getMaxZoomRatio());
            r.put("zoom", z.getZoomRatio());
        }
        ExposureState ex = camera.getCameraInfo().getExposureState();
        if (ex.isExposureCompensationSupported()) {
            Range<Integer> rg = ex.getExposureCompensationRange();
            Rational st = ex.getExposureCompensationStep();
            double step = st.doubleValue();
            r.put("evMin", rg.getLower() * step);
            r.put("evMax", rg.getUpper() * step);
            r.put("evStep", step);
        }
        r.put("torch", camera.getCameraInfo().hasFlashUnit());
        r.put("analysis", analysis != null);
        return r;
    }

    // ---------- khung xem: GLSurfaceView sau WebView ----------

    private void ensureView() {
        if (glView != null) return;
        WebView wv = getBridge().getWebView();
        ViewGroup parent = (ViewGroup) wv.getParent();
        glView = new GLSurfaceView(getContext());
        glView.setEGLContextClientVersion(2);
        glView.setPreserveEGLContextOnPause(true);
        renderer = new CamRenderer();
        glView.setRenderer(renderer);
        glView.setRenderMode(GLSurfaceView.RENDERMODE_WHEN_DIRTY);
        parent.addView(glView, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        wv.setBackgroundColor(Color.TRANSPARENT);
    }

    private void removeView() {
        if (glView == null) return;
        final GLSurfaceView v = glView;
        final CamRenderer r = renderer;
        v.queueEvent(r::release);
        ((ViewGroup) v.getParent()).removeView(v);
        glView = null;
        renderer = null;
        pendingRequest = null;
        getBridge().getWebView().setBackgroundColor(Color.parseColor("#0d0d0e"));
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (glView != null) glView.onPause();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (glView != null) glView.onResume();
    }

    private void onSurfaceRequest(@NonNull SurfaceRequest req) {
        req.setTransformationInfoListener(
            ContextCompat.getMainExecutor(getContext()),
            info -> {
                if (renderer != null) {
                    // rotation: cảm biến → khung đứng trên màn hình (dùng cho tỉ lệ khung + toạ độ lấy nét).
                    // Khi Surface nối thẳng camera, SurfaceTexture đã tự xoay ảnh về chiều tự nhiên của máy (và lật gương cam trước)
                    // → chỉ cần xoay thêm phần chênh giữa màn hình hiện tại và chiều tự nhiên.
                    int rot = info.getRotationDegrees();
                    boolean camT = info.hasCameraTransform();
                    int sensor = camera != null ? camera.getCameraInfo().getSensorRotationDegrees() : rot;
                    renderer.rotation = rot;
                    renderer.extra = camT ? ((rot - sensor) % 360 + 360) % 360 : rot;
                    renderer.mirror = front && !camT;
                    if (glView != null) glView.requestRender();
                }
            }
        );
        pendingRequest = req;
        fulfill();
    }

    /** Giao Surface cho CameraX khi đã có SurfaceTexture (tạo trên luồng GL). */
    private void fulfill() {
        SurfaceRequest req = pendingRequest;
        if (req == null || renderer == null || renderer.st == null) return;
        pendingRequest = null;
        Size res = req.getResolution();
        renderer.bufW = res.getWidth();
        renderer.bufH = res.getHeight();
        SurfaceTexture st = renderer.st;
        st.setDefaultBufferSize(res.getWidth(), res.getHeight());
        Surface s = new Surface(st);
        req.provideSurface(s, ContextCompat.getMainExecutor(getContext()), result -> s.release());
    }

    /** Khung ảnh (px CSS trong trang) → vùng vẽ trên GLSurfaceView. */
    @PluginMethod
    public void setRect(PluginCall call) {
        float d = getContext().getResources().getDisplayMetrics().density;
        WebView wv = getBridge().getWebView();
        final int x = Math.round(call.getFloat("x", 0f) * d) + wv.getLeft();
        final int y = Math.round(call.getFloat("y", 0f) * d) + wv.getTop();
        final int w = Math.round(call.getFloat("w", 0f) * d);
        final int h = Math.round(call.getFloat("h", 0f) * d);
        if (renderer != null) {
            renderer.rx = x;
            renderer.ry = y;
            renderer.rw = w;
            renderer.rh = h;
            glView.requestRender();
        }
        call.resolve();
    }

    /** LUT màu do phần web nướng: ảnh n*n × n, RGB 8 bit (base64). Không có data = hiện màu gốc. */
    @PluginMethod
    public void setLut(PluginCall call) {
        if (renderer == null) {
            call.resolve();
            return;
        }
        String data = call.getString("data", null);
        int n = call.getInt("n", 0);
        final byte[] bytes = data == null ? null : Base64.decode(data, Base64.DEFAULT);
        final CamRenderer r = renderer;
        glView.queueEvent(() -> r.uploadLut(bytes, n));
        glView.requestRender();
        call.resolve();
    }

    // ---------- điều khiển ----------

    @PluginMethod
    public void zoom(PluginCall call) {
        if (camera != null) camera.getCameraControl().setZoomRatio(call.getFloat("v", 1f));
        JSObject r = new JSObject();
        if (camera != null && camera.getCameraInfo().getZoomState().getValue() != null) r.put(
            "zoom",
            camera.getCameraInfo().getZoomState().getValue().getZoomRatio()
        );
        call.resolve(r);
    }

    @PluginMethod
    public void ev(PluginCall call) {
        if (camera != null) {
            ExposureState ex = camera.getCameraInfo().getExposureState();
            if (ex.isExposureCompensationSupported()) {
                double step = ex.getExposureCompensationStep().doubleValue();
                int idx = (int) Math.round(call.getDouble("v", 0.0) / step);
                Range<Integer> rg = ex.getExposureCompensationRange();
                camera.getCameraControl().setExposureCompensationIndex(Math.max(rg.getLower(), Math.min(rg.getUpper(), idx)));
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void torch(PluginCall call) {
        if (camera != null) camera.getCameraControl().enableTorch(Boolean.TRUE.equals(call.getBoolean("on", false)));
        call.resolve();
    }

    /** Lấy nét + đo sáng tại (x, y) 0..1 trong khung hình đứng (chưa lật gương). lock = giữ nguyên tới khi chạm lại. */
    @PluginMethod
    public void focus(PluginCall call) {
        if (camera == null || renderer == null) {
            call.resolve();
            return;
        }
        float x = call.getFloat("x", 0.5f), y = call.getFloat("y", 0.5f);
        boolean lock = Boolean.TRUE.equals(call.getBoolean("lock", false));
        // khung đứng → toạ độ theo hướng cảm biến
        float bx, by;
        switch (renderer.rotation) {
            case 90:
                bx = y;
                by = 1 - x;
                break;
            case 180:
                bx = 1 - x;
                by = 1 - y;
                break;
            case 270:
                bx = 1 - y;
                by = x;
                break;
            default:
                bx = x;
                by = y;
        }
        MeteringPoint p = new SurfaceOrientedMeteringPointFactory(1f, 1f).createPoint(bx, by);
        FocusMeteringAction.Builder b = new FocusMeteringAction.Builder(p, FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE);
        if (lock) b.disableAutoCancel();
        else b.setAutoCancelDuration(4, TimeUnit.SECONDS);
        camera.getCameraControl().startFocusAndMetering(b.build());
        call.resolve();
    }

    // ---------- chụp ----------

    @PluginMethod
    public void capture(PluginCall call) {
        if (capture == null) {
            call.reject("Camera chưa sẵn sàng");
            return;
        }
        File dir = new File(getContext().getCacheDir(), "cam");
        if (!dir.exists()) dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 60000) f.delete();
        File out = new File(dir, "IMG_" + System.currentTimeMillis() + ".jpg");
        capture.setTargetRotation(displayRotation());
        capture.takePicture(
            new ImageCapture.OutputFileOptions.Builder(out).build(),
            ContextCompat.getMainExecutor(getContext()),
            new ImageCapture.OnImageSavedCallback() {
                @Override
                public void onImageSaved(@NonNull ImageCapture.OutputFileResults res) {
                    JSObject r = new JSObject();
                    r.put("url", getBridge().getLocalUrl() + "/_capacitor_file_" + out.getAbsolutePath());
                    call.resolve(r);
                }

                @Override
                public void onError(@NonNull ImageCaptureException e) {
                    call.reject("Chụp lỗi: " + e.getMessage());
                }
            }
        );
    }

    // ---------- khung hình nhỏ cho phần web ----------

    private void analyze(@NonNull ImageProxy img) {
        try {
            long now = System.currentTimeMillis();
            if (now > wantFramesUntil || now - lastFrameAt < 90) return;
            lastFrameAt = now;
            Bitmap b = img.toBitmap();
            int rot = img.getImageInfo().getRotationDegrees();
            float s = Math.min(1f, 480f / Math.max(b.getWidth(), b.getHeight()));
            Matrix m = new Matrix();
            m.postScale(s, s);
            m.postRotate(rot);
            Bitmap up = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
            synchronized (frameLock) {
                latest = up;
            }
        } catch (Exception ignored) {} finally {
            img.close();
        }
    }

    /** Khung hình mới nhất (JPEG base64, cạnh dài ≤ max). Gọi liên tục thì luồng phân tích mới chạy. */
    @PluginMethod
    public void snap(PluginCall call) {
        wantFramesUntil = System.currentTimeMillis() + 2500;
        int max = call.getInt("max", 384);
        Bitmap b;
        synchronized (frameLock) {
            b = latest;
        }
        if (b == null) {
            call.resolve(new JSObject());
            return;
        }
        float s = Math.min(1f, (float) max / Math.max(b.getWidth(), b.getHeight()));
        Bitmap o = s < 1f ? Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * s)), Math.max(1, Math.round(b.getHeight() * s)), true) : b;
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        o.compress(Bitmap.CompressFormat.JPEG, 85, bo);
        JSObject r = new JSObject();
        r.put("data", Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP));
        r.put("w", o.getWidth());
        r.put("h", o.getHeight());
        call.resolve(r);
    }

    // ---------- thông tin ống kính ----------

    /** Liệt kê camera mà máy cho app dùng: hướng, tiêu cự quy đổi 35mm, camera vật lý bên trong (nếu có). */
    @PluginMethod
    public void lenses(PluginCall call) {
        JSArray list = new JSArray();
        try {
            CameraManager cm = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
            for (String id : cm.getCameraIdList()) list.put(lensInfo(cm, id, true));
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("lenses", list);
        call.resolve(r);
    }

    private JSObject lensInfo(CameraManager cm, String id, boolean deep) throws Exception {
        CameraCharacteristics c = cm.getCameraCharacteristics(id);
        JSObject o = new JSObject();
        o.put("id", id);
        Integer facing = c.get(CameraCharacteristics.LENS_FACING);
        o.put("facing", facing == null ? "?" : facing == CameraCharacteristics.LENS_FACING_FRONT ? "trước" : facing == CameraCharacteristics.LENS_FACING_BACK ? "sau" : "ngoài");
        float[] fl = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
        SizeF ss = c.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
        if (fl != null && fl.length > 0 && ss != null) {
            double diag = Math.hypot(ss.getWidth(), ss.getHeight());
            o.put("mm", Math.round(fl[0] * 43.27 / diag));
        }
        Size px = c.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE);
        if (px != null) o.put("mp", Math.round(px.getWidth() * (double) px.getHeight() / 1e5) / 10.0);
        if (deep && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            JSArray phys = new JSArray();
            for (String p : c.getPhysicalCameraIds()) {
                try {
                    phys.put(lensInfo(cm, p, false));
                } catch (Exception ignored) {}
            }
            o.put("physical", phys);
        }
        return o;
    }

    // ---------- bộ vẽ OpenGL ----------

    private class CamRenderer implements GLSurfaceView.Renderer {

        SurfaceTexture st;
        int camTex = 0, lutTex = 0, prog = 0, lutN = 0;
        volatile int rotation = 90, extra = 0, bufW = 4, bufH = 3;
        volatile int rx, ry, rw, rh;
        volatile boolean mirror;
        int surfW, surfH;
        final float[] stm = new float[16];
        FloatBuffer quad;

        private static final String VS =
            "attribute vec2 aPos; varying vec2 vUv;\n" +
            "void main(){ vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); gl_Position = vec4(aPos, 0.0, 1.0); }";
        private static final String FS =
            "#extension GL_OES_EGL_image_external : require\n" +
            "precision highp float;\n" +
            "varying vec2 vUv; uniform samplerExternalOES uCam; uniform sampler2D uLut;\n" +
            "uniform mat4 uST; uniform vec4 uCrop; uniform float uRot, uMirror, uN, uHasLut;\n" +
            "vec3 lut(vec3 c){ float n = uN; float b = clamp(c.b, 0.0, 1.0) * (n - 1.0); float b0 = floor(b); float b1 = min(b0 + 1.0, n - 1.0);\n" +
            "  float x = clamp(c.r, 0.0, 1.0) * (n - 1.0) + 0.5; float y = (clamp(c.g, 0.0, 1.0) * (n - 1.0) + 0.5) / n;\n" +
            "  vec3 a = texture2D(uLut, vec2((b0 * n + x) / (n * n), y)).rgb; vec3 d = texture2D(uLut, vec2((b1 * n + x) / (n * n), y)).rgb;\n" +
            "  return mix(a, d, b - b0); }\n" +
            "void main(){ vec2 u = vUv; if (uMirror > 0.5) u.x = 1.0 - u.x; u = uCrop.xy + u * uCrop.zw; vec2 b;\n" +
            "  if (uRot < 45.0) b = u; else if (uRot < 135.0) b = vec2(u.y, 1.0 - u.x); else if (uRot < 225.0) b = 1.0 - u; else b = vec2(1.0 - u.y, u.x);\n" +
            "  vec2 t = (uST * vec4(b.x, 1.0 - b.y, 0.0, 1.0)).xy; vec3 c = texture2D(uCam, t).rgb;\n" +
            "  if (uHasLut > 0.5) c = lut(c); gl_FragColor = vec4(c, 1.0); }";

        @Override
        public void onSurfaceCreated(GL10 unused, EGLConfig config) {
            int[] t = new int[2];
            GLES20.glGenTextures(2, t, 0);
            camTex = t[0];
            lutTex = t[1];
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTex);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
            lutN = 0;
            prog = program(VS, FS);
            quad = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            quad.put(new float[] { -1, -1, 1, -1, -1, 1, 1, 1 }).position(0);
            if (st != null) st.release();
            st = new SurfaceTexture(camTex);
            st.setOnFrameAvailableListener(s -> {
                GLSurfaceView v = glView;
                if (v != null) v.requestRender();
            });
            // ngữ cảnh GL mới → SurfaceTexture mới: xin CameraX cấp lại luồng xem trước
            getActivity()
                .runOnUiThread(() -> {
                    if (pendingRequest != null) fulfill();
                    else if (preview != null) preview.setSurfaceProvider(ContextCompat.getMainExecutor(getContext()), StlCameraPlugin.this::onSurfaceRequest);
                });
        }

        @Override
        public void onSurfaceChanged(GL10 unused, int w, int h) {
            surfW = w;
            surfH = h;
        }

        @Override
        public void onDrawFrame(GL10 unused) {
            GLES20.glViewport(0, 0, surfW, surfH);
            GLES20.glClearColor(0f, 0f, 0f, 1f);
            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
            if (st == null) return;
            try {
                st.updateTexImage();
            } catch (Exception e) {
                return;
            }
            if (rw <= 0 || rh <= 0) return;
            st.getTransformMatrix(stm);
            // phủ kín khung (cắt giữa) theo tỉ lệ khung hình đứng
            boolean side = rotation == 90 || rotation == 270;
            float fw = side ? bufH : bufW, fh = side ? bufW : bufH;
            float A = (float) rw / rh, F = fw / fh;
            float sx = 1f, sy = 1f;
            if (F > A) sx = A / F;
            else sy = F / A;
            GLES20.glViewport(rx, surfH - ry - rh, rw, rh);
            GLES20.glUseProgram(prog);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uCam"), 0);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE1);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTex);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uLut"), 1);
            GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uST"), 1, false, stm, 0);
            GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uCrop"), (1 - sx) / 2, (1 - sy) / 2, sx, sy);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uRot"), extra);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uMirror"), mirror ? 1f : 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uN"), Math.max(2, lutN));
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uHasLut"), lutN > 1 ? 1f : 0f);
            int aPos = GLES20.glGetAttribLocation(prog, "aPos");
            GLES20.glEnableVertexAttribArray(aPos);
            GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, quad);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        }

        void uploadLut(byte[] bytes, int n) {
            if (bytes == null || n < 2 || bytes.length < n * n * n * 3) {
                lutN = 0;
                return;
            }
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTex);
            GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1);
            GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGB, n * n, n, 0, GLES20.GL_RGB, GLES20.GL_UNSIGNED_BYTE, ByteBuffer.wrap(bytes));
            lutN = n;
        }

        void release() {
            if (st != null) st.release();
            st = null;
        }

        private int program(String vs, String fs) {
            int v = shader(GLES20.GL_VERTEX_SHADER, vs), f = shader(GLES20.GL_FRAGMENT_SHADER, fs);
            int p = GLES20.glCreateProgram();
            GLES20.glAttachShader(p, v);
            GLES20.glAttachShader(p, f);
            GLES20.glLinkProgram(p);
            return p;
        }

        private int shader(int type, String src) {
            int s = GLES20.glCreateShader(type);
            GLES20.glShaderSource(s, src);
            GLES20.glCompileShader(s);
            return s;
        }
    }
}
