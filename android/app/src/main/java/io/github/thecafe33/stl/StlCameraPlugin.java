package io.github.thecafe33.stl;

import android.Manifest;
import android.content.Context;
import android.content.ContentValues;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.opengl.EGL14;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import android.opengl.GLUtils;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.FileOutputStream;
import java.io.OutputStream;
import androidx.annotation.OptIn;
import androidx.camera.core.ExperimentalZeroShutterLag;
import androidx.camera.camera2.interop.Camera2CameraInfo;
import androidx.camera.camera2.interop.Camera2Interop;
import androidx.camera.core.CameraInfo;
import androidx.camera.core.FocusMeteringResult;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import androidx.camera.camera2.interop.ExperimentalCamera2Interop;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.TotalCaptureResult;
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
import androidx.camera.extensions.ExtensionMode;
import androidx.camera.extensions.ExtensionsManager;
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
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * Camera thuần Android cho STL (CameraX).
 *
 * Khung xem: vẽ bằng OpenGL ES trên một GLSurfaceView nằm SAU WebView (WebView trong suốt chỗ khung ảnh),
 * nên giao diện camera của phần web vẫn nằm trên. Màu (bộ màu + sáng + nhiệt độ + độ đậm...) do phần web "nướng"
 * Màu khung xem tính y hệt bộ vẽ của bản web (js/gl.js): chỉnh cơ bản (sáng, tông, màu, nhiệt độ, giữ màu da) chạy bằng
 * shader với vài thông số gửi xuống mỗi lần kéo – đổi ngay trong khung hình kế tiếp; bảng màu của bộ màu chỉ gửi một lần khi đổi.
 * Chụp: ImageCapture lấy ảnh đủ độ phân giải, ghi ra file tạm; phần web đọc về và xử lý giống hệt bản web.
 * Khung hình nhỏ (đo sáng tự động, AI so dáng) lấy từ ImageAnalysis khi phần web cần.
 */
@CapacitorPlugin(name = "StlCamera", permissions = { @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }) })
public class StlCameraPlugin extends Plugin {

    private ProcessCameraProvider provider;
    private volatile Camera camera;
    private Preview preview;
    private ImageCapture capture;
    private ImageAnalysis analysis;
    private ExecutorService worker;
    // số ảnh đã bấm mà camera chưa giao: chưa về hết thì chưa tháo / dựng lại camera (tháo là mất ảnh)
    private final java.util.concurrent.atomic.AtomicInteger inFlight = new java.util.concurrent.atomic.AtomicInteger();
    private int openGen = 0;                        // tăng mỗi lần mở / đóng: việc đóng đang chờ mà đã mở lại thì bỏ
    private ExecutorService encExec;                // nén bản gốc song song với lượt áp màu
    private ExecutorService capExec, proc;          // nhận ảnh chụp (nhanh, trả bộ đệm ngay) · xử lý + lưu (tuần tự)
    private byte[] lutBytes;                        // bảng màu đang dùng – để áp cho ảnh chụp đúng như khung xem
    private int lutN;
    private DisplayManager.DisplayListener rotListener;
    private boolean front = false;
    // Ống tele riêng (máy cho app ngoài dùng như một camera độc lập): phóng tới tiêu cự của nó thì chuyển hẳn sang
    // ống đó thay vì cắt số từ ống chính (cắt 5x từ ống chính mất rất nhiều chi tiết). Phần web chỉ thấy một dải phóng liền.
    private String teleId;
    private float teleK = 0f, teleMax = 1f, mainMin = 1f, mainMax = 1f;
    private boolean onTele = false;
    // lấy nét: chạm gần đây / khoá AE-AF thì giữ nguyên lúc chụp, còn lại lấy nét lại ngay trước khi chụp
    private volatile long tapAt = 0;
    private volatile boolean afLock = false;
    // trạng thái lấy nét / thời gian phơi sáng của khung xem trước (-1 = không biết, vd. chế độ của hãng)
    private volatile int afState = -1;
    private volatile int aeState = -1;
    private volatile boolean focusing = false;      // đang lấy nét tại điểm vừa chạm
    private boolean aeLocked = false;               // đã xin máy khoá phơi sáng (chỉ đụng tới từ luồng chính)
    private volatile int focusGen = 0;              // chạm chỗ khác / dựng lại camera: kết quả của lần chạm trước bỏ đi
    private volatile long expNs = 0;
    // xử lý ảnh của chính máy (CameraX Extensions: Tự động / HDR – nhiều khung, khử nhiễu, tông như camera gốc) nếu hãng mở cho app khác
    private ExtensionsManager extMgr;
    private int extMode = -1;
    private boolean wantHdr = false;     // người dùng bật HDR của máy (nhiều khung: ít nhiễu hơn nhưng phải giữ máy lâu); mặc định chụp nhanh một khung
    private boolean extAvail = false;    // máy có mở HDR cho app ngoài ở camera đang dùng
    private boolean extBroken = false;   // chế độ của hãng từng lỗi khi dựng: không thử lại trong lần chạy này

    private GLSurfaceView glView;
    private CamRenderer renderer;
    private SurfaceRequest pendingRequest;

    // khung hình nhỏ mới nhất cho phần web (đã xoay đứng)
    private final Object frameLock = new Object();
    private Bitmap latest;
    private volatile long wantFramesUntil = 0;
    private volatile long lastFrameAt = 0;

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

    // khung xem 60 hình/giây khi đủ sáng; cảnh tối về 30 để cảm biến được phơi lâu, ảnh chụp không nhiễu thêm
    private Range<Integer> fps30 = null, fps60 = null;
    private volatile boolean fast = false;
    private volatile long fastAt = 0;

    private void doStart(PluginCall call) {
        front = "user".equals(call.getString("facing", "environment"));
        wantHdr = Boolean.TRUE.equals(call.getBoolean("hdr", false));
        getActivity()
            .runOnUiThread(() -> {
                try {
                    openGen++;
                    ensureView();
                    ListenableFuture<ProcessCameraProvider> f = ProcessCameraProvider.getInstance(getContext());
                    f.addListener(
                        () -> {
                            try {
                                provider = f.get();
                                Runnable open = () -> {
                                    try {
                                        bind();
                                        warmGpu();
                                        watchRotation(true);
                                        call.resolve(state());
                                    } catch (Exception e) {
                                        call.reject("Không mở được camera: " + e.getMessage());
                                    }
                                };
                                Runnable go = () -> whenIdle(open);
                                if (extMgr != null) {
                                    go.run();
                                    return;
                                }
                                ListenableFuture<ExtensionsManager> ef = ExtensionsManager.getInstanceAsync(getContext(), provider);
                                ef.addListener(
                                    () -> {
                                        try {
                                            extMgr = ef.get();
                                        } catch (Exception e) {
                                            extMgr = null;
                                        }
                                        go.run();
                                    },
                                    ContextCompat.getMainExecutor(getContext())
                                );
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

    /** Chạy trên luồng chính khi mọi ảnh đang chụp đã về (chờ tối đa 5 giây). */
    private void whenIdle(Runnable run) {
        whenIdle(run, SystemClock.elapsedRealtime() + 5000);
    }

    private void whenIdle(Runnable run, long until) {
        if (inFlight.get() <= 0 || SystemClock.elapsedRealtime() > until) run.run();
        else new Handler(Looper.getMainLooper()).postDelayed(() -> whenIdle(run, until), 60);
    }

    private int displayRotation() {
        WebView wv = getBridge().getWebView();
        return wv.getDisplay() != null ? wv.getDisplay().getRotation() : Surface.ROTATION_0;
    }

    @OptIn(markerClass = { ExperimentalZeroShutterLag.class, ExperimentalCamera2Interop.class })
    private void bind() {
        provider.unbindAll();
        int rot = displayRotation();
        ResolutionSelector ratio43 = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .build();
        // ảnh chụp: cỡ gộp điểm (~12,5MP, tối đa 16MP). Cảm biến 200MP có máy đưa cả cỡ 50MP vào danh sách thường: chọn nhầm thì
        // chụp và lưu chậm gấp mấy lần mà mỗi điểm ảnh nhiễu hơn, bị khử nhiễu bệt hơn.
        ResolutionSelector photoSize = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .setResolutionStrategy(new ResolutionStrategy(new Size(4700, 3530), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
            .build();
        if (!front && teleK == 0f) findTele();
        if (front || teleId == null) onTele = false;
        CameraSelector base = front ? CameraSelector.DEFAULT_FRONT_CAMERA : onTele ? byId(teleId) : CameraSelector.DEFAULT_BACK_CAMERA;
        CameraSelector sel = base;
        extMode = -1;
        extAvail = false;
        if (extMgr != null && !extBroken) {
            // chỉ HDR: chế độ Tự động của hãng tự chuyển sang chụp đêm khi thiếu sáng (phơi 1–3 giây) → ảnh nhoè nếu máy / người động
            for (int m : new int[] { ExtensionMode.HDR }) {
                try {
                    if (extMgr.isExtensionAvailable(base, m)) {
                        extAvail = true;
                        if (!wantHdr) break;
                        sel = extMgr.getExtensionEnabledCameraSelector(base, m);
                        extMode = m;
                        break;
                    }
                } catch (Exception ignored) {}
            }
        }
        afState = -1;
        aeState = -1;
        expNs = 0;
        // camera mới: khoá và lần lấy nét của camera cũ không còn hiệu lực
        focusGen++;
        focusing = false;
        afLock = false;
        aeLocked = false;
        if (renderer != null) renderer.hold = false;
        // giới hạn thời gian phơi sáng (khung hình/giây tối thiểu cao) để cảnh động / tay rung không nhoè – áp cho cả khung xem lẫn ảnh chụp
        Range<Integer> fps = extMode < 0 ? fastFps(base, 30) : null;
        fps30 = fps;
        fps60 = extMode < 0 ? fastFps(base, 60) : null;
        if (fps60 != null && fps60.getUpper() < 50) fps60 = null;
        fast = false;
        fastAt = SystemClock.elapsedRealtime();
        final boolean ois = extMode < 0 && hasOis(base);   // chống rung quang (ống chính, tele): bật hẳn, không trông vào mặc định của máy
        Preview.Builder pb = new Preview.Builder().setResolutionSelector(ratio43).setTargetRotation(rot);
        if (extMode < 0) {
            Camera2Interop.Extender<Preview> pe = new Camera2Interop.Extender<>(pb);
            if (fps != null) pe.setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fps);
            if (ois) pe.setCaptureRequestOption(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE, CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON);
            pe.setSessionCaptureCallback(new CameraCaptureSession.CaptureCallback() {
                @Override
                public void onCaptureCompleted(@NonNull CameraCaptureSession s, @NonNull CaptureRequest rq, @NonNull TotalCaptureResult tr) {
                    Integer af = tr.get(CaptureResult.CONTROL_AF_STATE);
                    if (af != null) afState = af;
                    Integer ae = tr.get(CaptureResult.CONTROL_AE_STATE);
                    if (ae != null) aeState = ae;
                    Long et = tr.get(CaptureResult.SENSOR_EXPOSURE_TIME);
                    if (et != null) expNs = et;
                    Integer is = tr.get(CaptureResult.SENSOR_SENSITIVITY);
                    if (et != null && is != null) tuneFps(et, is);
                }
            });
        }
        preview = pb.build();
        ImageCapture.Builder cb = new ImageCapture.Builder()
            // chụp ngay khung đang có (không chạy bước đo sáng trước khi chụp – bước đó trễ 0,3–1 giây, bấm xong máy đã lệch khung);
            .setCaptureMode(extMode < 0 ? ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY : ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
            .setJpegQuality(95)
            .setResolutionSelector(photoSize)
            .setTargetRotation(rot);
        if (extMode < 0) {
            Camera2Interop.Extender<ImageCapture> ce = new Camera2Interop.Extender<>(cb)
                // một khung mà khử nhiễu mức cao thì vân gạch, vải bệt như tranh màu nước: để máy khử nhẹ, phần còn lại STL khử theo ISO
                .setCaptureRequestOption(CaptureRequest.NOISE_REDUCTION_MODE, CaptureRequest.NOISE_REDUCTION_MODE_FAST)
                .setCaptureRequestOption(CaptureRequest.EDGE_MODE, CaptureRequest.EDGE_MODE_HIGH_QUALITY);
            if (fps != null) ce.setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fps);
            if (ois) ce.setCaptureRequestOption(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE, CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON);
        }
        capture = cb.build();
        analysis = new ImageAnalysis.Builder()
            .setResolutionSelector(
                new ResolutionSelector.Builder()
                    .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                    .setResolutionStrategy(
                        new ResolutionStrategy(new Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)
                    )
                    .build()
            )
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .setTargetRotation(rot)
            .build();
        if (worker == null) worker = Executors.newSingleThreadExecutor();
        analysis.setAnalyzer(worker, this::analyze);
        preview.setSurfaceProvider(ContextCompat.getMainExecutor(getContext()), this::onSurfaceRequest);
        boolean anaOk = true;
        if (extMode >= 0) {
            try {
                anaOk = extMgr.isImageAnalysisSupported(base, extMode);
            } catch (Exception e) {
                anaOk = false;
            }
        }
        try {
            if (anaOk) camera = provider.bindToLifecycle((LifecycleOwner) getActivity(), sel, preview, capture, analysis);
            else throw new IllegalStateException("analysis");
        } catch (Exception e) {
            // máy yếu / chế độ của hãng không chạy được 3 luồng: bỏ luồng phân tích (mất đo sáng tự động / AI so dáng)
            provider.unbindAll();
            analysis = null;
            try {
                camera = provider.bindToLifecycle((LifecycleOwner) getActivity(), sel, preview, capture);
            } catch (Exception e2) {
                if (extMode < 0) throw e2;
                // chế độ của hãng lỗi: dựng lại như thường
                extBroken = true;
                bind();
            }
        }
    }

    /**
     * Dải khung hình/giây cho đo sáng tự động: chọn dải có mức thấp nhất cao nhất (≤ 30) – máy không được kéo dài phơi sáng
     * quá ~1/30 giây (mặc định nhiều máy cho tới 1/7–1/15 giây trong nhà → người đi lại / tay rung là nhoè). null = để mặc định.
     */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private Range<Integer> fastFps(CameraSelector sel, int top) {
        try {
            List<CameraInfo> l = sel.filter(provider.getAvailableCameraInfos());
            if (l.isEmpty()) return null;
            Range<Integer>[] rs = Camera2CameraInfo.from(l.get(0)).getCameraCharacteristic(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
            if (rs == null) return null;
            Range<Integer> best = null;
            for (Range<Integer> r : rs) {
                // mức dưới 20–30: cảnh tối vẫn được phơi tới 1/30 giây như cũ (không lấy dải khoá cứng 60–60, ảnh tối sẽ nhiễu)
                if (r.getUpper() > top || r.getLower() < 20 || r.getLower() > 30) continue;
                if (best == null || r.getUpper() > best.getUpper() || (r.getUpper().equals(best.getUpper()) && r.getLower() > best.getLower())) best = r;
            }
            return best;
        } catch (Exception e) {
            return null;
        }
    }

    /** Đủ sáng để phơi 1/60 giây mà ISO vẫn thấp thì cho khung xem chạy 60 hình/giây; thiếu sáng thì về 30. Có khoảng đệm để không nhảy qua lại. */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private void tuneFps(long ns, int iso) {
        if (fps30 == null || fps60 == null) return;
        long now = SystemClock.elapsedRealtime();
        if (now - fastAt < 1500 || inFlight.get() > 0 || afLock || focusing) return;   // không đổi nhịp khi đang chụp
        double at60 = iso * (ns / 16_700_000.0);   // ISO cần có nếu phơi 1/60 giây
        boolean want = fast ? at60 < 500 : at60 < 320;
        if (want == fast) return;
        fast = want;
        fastAt = now;
        final Camera c = camera;
        getActivity().runOnUiThread(() -> {
            if (c != null && c == camera) requestOptions(c);
        });
    }

    /** Nhịp khung + khoá phơi sáng của máy. Mỗi lần đặt là thay cả bộ, nên hai thứ phải gửi cùng nhau. Chỉ gọi khi không dùng chế độ của hãng. */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private void requestOptions(Camera c) {
        if (extMode >= 0) return;
        try {
            androidx.camera.camera2.interop.CaptureRequestOptions.Builder b = new androidx.camera.camera2.interop.CaptureRequestOptions.Builder();
            Range<Integer> f = fast ? fps60 : fps30;
            if (f != null) b.setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, f);
            if (aeLocked) b.setCaptureRequestOption(CaptureRequest.CONTROL_AE_LOCK, true);
            androidx.camera.camera2.interop.Camera2CameraControl.from(c.getCameraControl()).setCaptureRequestOptions(b.build());
        } catch (Exception ignored) {}
    }

    /** Máy cho khoá phơi sáng không. */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private static boolean canLockAe(Camera c) {
        try {
            return Boolean.TRUE.equals(Camera2CameraInfo.from(c.getCameraInfo()).getCameraCharacteristic(CameraCharacteristics.CONTROL_AE_LOCK_AVAILABLE));
        } catch (Exception e) {
            return false;
        }
    }

    /** Ống không lấy nét được (tiêu điểm cố định): góc rộng của máy đích, hoặc camera tự khai khoảng nét gần nhất = 0. */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private boolean fixedLens(Camera c) {
        try {
            if (!front) {
                ZoomState z = c.getCameraInfo().getZoomState().getValue();
                if (!onTele && z != null && z.getZoomRatio() < 0.95f) return true;
            }
            Float d = Camera2CameraInfo.from(c.getCameraInfo()).getCameraCharacteristic(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE);
            return d != null && d == 0f;
        } catch (Exception e) {
            return false;
        }
    }

    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private boolean hasOis(CameraSelector sel) {
        try {
            List<CameraInfo> l = sel.filter(provider.getAvailableCameraInfos());
            int[] m = l.isEmpty() ? null : Camera2CameraInfo.from(l.get(0)).getCameraCharacteristic(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION);
            if (m != null) for (int v : m) if (v == CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_ON) return true;
        } catch (Exception ignored) {}
        return false;
    }

    /** Camera theo mã (Camera2) – dùng cho ống tele riêng. */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private static CameraSelector byId(String id) {
        return new CameraSelector.Builder()
            .addCameraFilter(list -> {
                List<CameraInfo> o = new ArrayList<>();
                for (CameraInfo ci : list) if (id.equals(Camera2CameraInfo.from(ci).getCameraId())) o.add(ci);
                return o;
            })
            .build();
    }

    /** Tiêu cự quy đổi 35mm của một camera (0 nếu máy không báo). */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private static double eqMm(Camera2CameraInfo c) {
        float[] fl = c.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
        SizeF ss = c.getCameraCharacteristic(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
        if (fl == null || fl.length == 0 || ss == null) return 0;
        return fl[0] * 43.27 / Math.hypot(ss.getWidth(), ss.getHeight());
    }

    /** Tìm ống tele sau (tiêu cự ≥ 1,8 lần ống chính) mà máy mở cho app ngoài. Không có thì teleId = null. */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private void findTele() {
        teleK = -1f;
        teleId = null;
        try {
            List<CameraInfo> all = provider.getAvailableCameraInfos();
            List<CameraInfo> mains = CameraSelector.DEFAULT_BACK_CAMERA.filter(all);
            if (mains.isEmpty()) return;
            Camera2CameraInfo m = Camera2CameraInfo.from(mains.get(0));
            double mm0 = eqMm(m);
            if (mm0 <= 0) return;
            for (CameraInfo ci : all) {
                Camera2CameraInfo c = Camera2CameraInfo.from(ci);
                Integer f = c.getCameraCharacteristic(CameraCharacteristics.LENS_FACING);
                if (f == null || f != CameraCharacteristics.LENS_FACING_BACK || c.getCameraId().equals(m.getCameraId())) continue;
                double k = eqMm(c) / mm0;
                if (k >= 1.8 && k > teleK) {
                    teleK = (float) k;
                    teleId = c.getCameraId();
                    float mx = 1f;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        Range<Float> zr = c.getCameraCharacteristic(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
                        if (zr != null) mx = zr.getUpper();
                    }
                    if (mx <= 1f) {
                        Float dz = c.getCameraCharacteristic(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM);
                        if (dz != null) mx = dz;
                    }
                    teleMax = Math.max(1f, mx);
                }
            }
        } catch (Exception e) {
            teleId = null;
        }
        if (teleId == null) teleK = -1f;
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity()
            .runOnUiThread(() -> {
                final int gen = ++openGen;
                watchRotation(false);
                // khung xem (đã bị trang che) và camera chỉ tháo sau khi ảnh vừa bấm đã về: tháo mặt vẽ trước là phiên chụp bị huỷ
                whenIdle(() -> {
                    if (gen != openGen) return;   // đã mở lại
                    if (provider != null) provider.unbindAll();
                    removeView();
                    camera = null;
                    preview = null;
                    capture = null;
                    analysis = null;
                    if (proc != null) proc.execute(this::gpuRelease);   // chạy sau các ảnh còn đang xử lý
                });
                synchronized (frameLock) {
                    latest = null;
                }
                call.resolve();
            });
    }

    /** Xoay máy khi đang mở camera (máy tính bảng, xoay ngang): báo cho CameraX chiều mới của màn hình. */
    private void watchRotation(boolean on) {
        DisplayManager dm = (DisplayManager) getContext().getSystemService(Context.DISPLAY_SERVICE);
        if (rotListener != null) {
            dm.unregisterDisplayListener(rotListener);
            rotListener = null;
        }
        if (!on) return;
        rotListener = new DisplayManager.DisplayListener() {
            @Override
            public void onDisplayAdded(int id) {}

            @Override
            public void onDisplayRemoved(int id) {}

            @Override
            public void onDisplayChanged(int id) {
                int r = displayRotation();
                if (preview != null) preview.setTargetRotation(r);
                if (capture != null) capture.setTargetRotation(r);
                if (analysis != null) analysis.setTargetRotation(r);
            }
        };
        dm.registerDisplayListener(rotListener, null);
    }

    private JSObject state() {
        JSObject r = new JSObject();
        if (camera == null) return r;
        ZoomState z = camera.getCameraInfo().getZoomState().getValue();
        if (z != null) {
            if (!onTele) {
                mainMin = z.getMinZoomRatio();
                mainMax = z.getMaxZoomRatio();
            }
            boolean tele = !front && teleId != null;
            // dải phóng liền: ống chính (kể cả góc rộng nếu có) → ống tele (nhân thêm phóng số của nó)
            r.put("zoomMin", tele ? mainMin : z.getMinZoomRatio());
            r.put("zoomMax", tele ? Math.max(mainMax, teleK * teleMax) : z.getMaxZoomRatio());
            r.put("zoom", onTele ? z.getZoomRatio() * teleK : z.getZoomRatio());
            r.put("tele", tele ? teleK : 0);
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
        r.put("ext", extMode == ExtensionMode.AUTO ? "auto" : extMode == ExtensionMode.HDR ? "hdr" : "");
        r.put("hdrAvail", extAvail);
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

    /** Bảng màu của bộ màu (ảnh n*n × n, RGB 8 bit, base64) – chỉ gửi khi đổi bộ màu. Không có data = không bộ màu. */
    @PluginMethod
    public void setLook(PluginCall call) {
        if (renderer == null) {
            call.resolve();
            return;
        }
        String data = call.getString("data", null);
        int n = call.getInt("n", 0);
        final byte[] bytes = data == null ? null : Base64.decode(data, Base64.DEFAULT);
        final CamRenderer r = renderer;
        // bảng màu và thông số đổi trong cùng một khung hình: bấm chụp đúng lúc đổi màu vẫn ra trọn màu cũ hoặc trọn màu mới
        glView.queueEvent(() -> {
            synchronized (r) {
                r.uploadLut(bytes, n);
                lutBytes = bytes;
                lutN = n;
                setParams(r, call);
            }
        });
        glView.requestRender();
        call.resolve();
    }

    /** Thông số chỉnh (cùng thang với bản web: -100..100) + cường độ bộ màu 0..1 + giữ màu da 0..1. */
    @PluginMethod
    public void params(PluginCall call) {
        final CamRenderer r = renderer;
        if (r != null) {
            // cùng hàng đợi với setLook để không vượt trước bảng màu đang chờ nạp
            glView.queueEvent(() -> {
                synchronized (r) {
                    setParams(r, call);
                }
            });
            glView.requestRender();
        }
        call.resolve();
    }

    private static void setParams(CamRenderer r, PluginCall call) {
        r.pExposure = call.getFloat("exposure", 0f) / 100f * 2f;
        r.pContrast = call.getFloat("contrast", 0f) / 100f * 0.5f;
        r.pHighlights = call.getFloat("highlights", 0f) / 100f;
        r.pShadows = call.getFloat("shadows", 0f) / 100f;
        r.pSaturation = call.getFloat("saturation", 0f) / 100f;
        r.pTemp = call.getFloat("temperature", 0f) / 100f;
        r.pGuard = call.getFloat("guard", 0f);
        r.pIntensity = call.getFloat("k", 0f);
        r.pSoft = call.getFloat("soft", 0f) / 100f;
        r.pGlow = call.getFloat("glow", 0f) / 100f;
        r.pGrain = call.getFloat("grain", 0f) / 100f;
        r.pSkinK = call.getFloat("skinK", 0f);
        r.pSkinH = call.getFloat("skinH", 0f);
        r.pSkinHk = call.getFloat("skinHk", 0f);
        r.pSkinC = call.getFloat("skinC", 1f);
        r.pSkinL = call.getFloat("skinL", 0f);
        r.pBase = call.getFloat("base", 0f) / 100f;
        r.pIcam = call.getFloat("icam", 0f);
        r.pIcomp = call.getFloat("icomp", 0.3f);
        r.pIwb = call.getFloat("iwb", 0.5f);
        r.pIvib = call.getFloat("ivib", 1f);
        r.pIcu = call.getFloat("icu", 0.0069f);
        r.pIcv = call.getFloat("icv", -0.0172f);
        r.pIt = call.getFloat("it", 0f);
        r.pImode = call.getFloat("imode", 0f);
        r.rev = call.getInt("rev", 0);
        r.look = call.getString("look", "");
        r.apply = Boolean.TRUE.equals(call.getBoolean("apply", false));
    }

    // ---------- điều khiển ----------

    @PluginMethod
    public void zoom(PluginCall call) {
        final float v = call.getFloat("v", 1f);
        // có ống tele riêng: tới tiêu cự của nó thì chuyển ống (lùi lại dưới 90% mới về ống chính – tránh nhảy qua lại khi chụm tay)
        boolean want = !front && teleId != null && (onTele ? v >= teleK * 0.9f : v >= teleK * 0.98f);
        if (want != onTele && provider != null) {
            getActivity()
                .runOnUiThread(() -> whenIdle(() -> {
                    onTele = want;
                    afLock = false;
                    tapAt = 0;
                    try {
                        bind();
                    } catch (Exception e) {
                        // ống tele không mở được: quay về ống chính, bỏ hẳn ống tele trong lần chạy này
                        onTele = false;
                        teleId = null;
                        try {
                            bind();
                        } catch (Exception ignored) {}
                    }
                    if (camera != null) camera.getCameraControl().setZoomRatio(onTele ? Math.max(1f, v / teleK) : v);
                    JSObject r = new JSObject();
                    r.put("zoom", onTele ? Math.max(teleK, v) : v);
                    call.resolve(r);
                }));
            return;
        }
        if (camera != null) camera.getCameraControl().setZoomRatio(onTele ? Math.max(1f, v / teleK) : v);
        JSObject r = new JSObject();
        ZoomState z = camera != null ? camera.getCameraInfo().getZoomState().getValue() : null;
        // trả mức vừa đặt (trong dải máy cho phép): z.getZoomRatio() lúc này còn là mức cũ, máy cập nhật sau một nhịp
        if (z != null) r.put("zoom", onTele ? Math.max(teleK, v) : Math.max(z.getMinZoomRatio(), Math.min(z.getMaxZoomRatio(), v)));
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

    /**
     * Lấy nét + đo sáng tại (x, y) 0..1 trong khung hình đứng (chưa lật gương). lock = giữ nguyên tới khi chạm lại.
     * Trả về khi máy đã làm xong: focused (nét tại điểm chạm), fixed (ống không lấy nét được), ae (máy đã khoá phơi sáng), cancelled (đã chạm chỗ khác).
     */
    @PluginMethod
    public void focus(PluginCall call) {
        if (camera == null || renderer == null) {
            call.reject("Camera chưa sẵn sàng");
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
        final int gen = ++focusGen;
        focusing = true;
        tapAt = System.currentTimeMillis();
        getActivity().runOnUiThread(() -> startFocus(call, p, lock, gen));
    }

    private void startFocus(PluginCall call, MeteringPoint p, boolean lock, int gen) {
        final Camera c = camera;
        if (c == null || gen != focusGen) {
            focusDone(call, gen, false, false, false);
            return;
        }
        // chạm mới: bỏ khoá cũ để máy đo sáng lại
        afLock = false;
        if (renderer != null) renderer.hold = false;
        if (aeLocked) {
            aeLocked = false;
            requestOptions(c);
        }
        final boolean fixed = fixedLens(c);
        final AtomicBoolean once = new AtomicBoolean(false);
        final Handler ui = new Handler(Looper.getMainLooper());
        try {
            FocusMeteringAction.Builder b = new FocusMeteringAction.Builder(p, fixed ? FocusMeteringAction.FLAG_AE : FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE);
            if (lock) b.disableAutoCancel();
            else b.setAutoCancelDuration(4, TimeUnit.SECONDS);
            ListenableFuture<FocusMeteringResult> f = c.getCameraControl().startFocusAndMetering(b.build());
            f.addListener(
                () -> {
                    if (!once.compareAndSet(false, true)) return;
                    boolean ok = false;
                    try {
                        ok = !fixed && f.get().isFocusSuccessful();
                    } catch (Exception ignored) {}
                    focusResult(call, c, gen, lock, ok, fixed);
                },
                ContextCompat.getMainExecutor(getContext())
            );
        } catch (Exception e) {
            if (once.compareAndSet(false, true)) focusResult(call, c, gen, lock, false, fixed);
        }
        // máy không trả lời: coi như chưa lấy được nét
        ui.postDelayed(() -> {
            if (once.compareAndSet(false, true)) focusResult(call, c, gen, lock, false, fixed);
        }, 3000);
    }

    /** Có kết quả lấy nét. Muốn khoá thì chờ đo sáng ổn định (tối đa 0,8 giây), khoá phơi sáng rồi đợi máy báo đã khoá. */
    private void focusResult(PluginCall call, Camera c, int gen, boolean lock, boolean focused, boolean fixed) {
        if (gen == focusGen) focusing = false;
        if (!lock || gen != focusGen || c != camera || extMode >= 0 || !canLockAe(c)) {
            if (lock && gen == focusGen) hold(focused);
            focusDone(call, gen, focused, fixed, false);
            return;
        }
        final Handler ui = new Handler(Looper.getMainLooper());
        final long t0 = SystemClock.elapsedRealtime();
        final long[] asked = { 0 };
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (gen != focusGen || c != camera) {
                    focusDone(call, gen, focused, fixed, false);
                    return;
                }
                long now = SystemClock.elapsedRealtime();
                int st = aeState;
                if (asked[0] == 0) {
                    // 200 ms đầu còn là trạng thái của vùng đo cũ
                    if (now - t0 > 800 || (now - t0 > 200 && (st == CaptureResult.CONTROL_AE_STATE_CONVERGED || st == CaptureResult.CONTROL_AE_STATE_FLASH_REQUIRED))) {
                        aeLocked = true;
                        requestOptions(c);
                        asked[0] = now;
                    }
                } else if (st == CaptureResult.CONTROL_AE_STATE_LOCKED) {
                    hold(true);
                    focusDone(call, gen, focused, fixed, true);
                    return;
                } else if (now - asked[0] > 700) {
                    aeLocked = false;   // máy không chịu khoá: trả đo sáng về bình thường, không báo khoá
                    requestOptions(c);
                    hold(focused);
                    focusDone(call, gen, focused, fixed, false);
                    return;
                }
                ui.postDelayed(this, 40);
            }
        });
    }

    private void hold(boolean on) {
        afLock = on;
        if (renderer != null) renderer.hold = on;
    }

    private void focusDone(PluginCall call, int gen, boolean focused, boolean fixed, boolean ae) {
        JSObject r = new JSObject();
        r.put("focused", focused);
        r.put("fixed", fixed);
        r.put("ae", ae);
        r.put("cancelled", gen != focusGen);
        call.resolve(r);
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

    /**
     * Chụp và lưu hoàn toàn phía Android: cắt đúng khung, áp màu bằng GPU (cùng shader với khung xem) trên ảnh đủ độ phân giải,
     * ghi thẳng vào Thư viện (Pictures/STL). Phần web chỉ nhận bản gốc đã cắt (để mở trong trình sửa) và ảnh nhỏ.
     * Vào: aspect (rộng/cao khung), mirror (camera trước), name, apply (có chỉnh màu không).
     */
    @PluginMethod
    public void shoot(PluginCall call) {
        if (capture == null) {
            call.reject("Camera chưa sẵn sàng");
            return;
        }
        final double aspect = call.getDouble("aspect", 0.75);
        final boolean mir = Boolean.TRUE.equals(call.getBoolean("mirror", false));
        final CamRenderer r = renderer;
        final Object id = call.getInt("id", 0);
        // 0..17 như trước · 18..24 Icam (cường độ, độ nén, sửa ám, độ đậm, ám đích u, v, dịch tone)
        // lấy trọn một bản: thông số, bảng màu, tên bộ màu của đúng khung đang thấy
        float[] prm;
        final byte[] lb;
        final int ln, rev;
        final String look;
        final boolean apply;
        if (r == null) {
            prm = new float[] { 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.3f, 0.5f, 1, 0, 0, 0, 0 };
            lb = null;
            ln = 0;
            rev = 0;
            look = "";
            apply = false;
        } else {
            synchronized (r) {
                prm = new float[] { r.pExposure, r.pContrast, r.pHighlights, r.pShadows, r.pSaturation, r.pTemp, r.pGuard, r.pIntensity,
            r.pSoft, r.pGlow, r.pGrain, r.pSkinK, r.pSkinH, r.pSkinHk, r.pSkinC, r.pSkinL, r.pBase, 0, r.pIcam, r.pIcomp, r.pIwb, r.pIvib, r.pIcu, r.pIcv, r.pIt, r.pImode };
                lb = lutBytes;
                ln = lutN;
                rev = r.rev;
                look = r.look;
                apply = r.apply;
            }
        }
        final String stem = call.getString("name", "STL_" + System.currentTimeMillis());
        // chế độ của hãng: ảnh chụp đã có tông như camera gốc → không bù Tông nền lần nữa (khung xem thì vẫn bù)
        final boolean ext = extMode >= 0;
        if (ext) prm[16] = 0f;
        else if (r != null && r.hold) {
            prm = java.util.Arrays.copyOf(prm, 28);   // 26, 27: độ sáng chung + vùng sáng đang giữ
            prm[26] = r.iKey;
            prm[27] = r.iHi;
        }
        // khử nhiễu ảnh chụp khi máy không tự xử lý nhiều khung
        prm[17] = ext ? 0f : 1f;   // 1 = để process() đặt theo ISO của ảnh
        final float[] use = prm;
        if (capExec == null) capExec = fastThread("stl-cap");
        if (proc == null) proc = fastThread("stl-proc");
        final ImageCapture cap = capture;
        final int rot0 = displayRotation();
        final long t0 = SystemClock.elapsedRealtime();
        final long[] tm = { t0, 0 };   // lúc cảm biến bắt đầu phơi · lúc nhận xong ảnh
        final AtomicBoolean freed = new AtomicBoolean(false);
        // báo phần web một lần cho mỗi ảnh: cảm biến chụp xong, rời máy được
        final Runnable free = () -> {
            if (freed.compareAndSet(false, true)) {
                JSObject o = new JSObject();
                o.put("id", id);
                notifyListeners("shutter", o);
            }
        };
        ZoomState zs = camera != null ? camera.getCameraInfo().getZoomState().getValue() : null;
        final double zoomK = (zs != null ? zs.getZoomRatio() : 1) * (onTele ? teleK : 1);   // mức phóng lúc bấm, so với ống chính
        inFlight.incrementAndGet();
        final java.util.concurrent.atomic.AtomicReference<float[]> seen = new java.util.concurrent.atomic.AtomicReference<>();   // độ sáng khung xem lúc bấm
        buzz("shot");
        quickThumb(r, seen);
        Runnable fire = () -> {
            cap.setTargetRotation(rot0);
            cap.takePicture(
                capExec,
                new ImageCapture.OnImageCapturedCallback() {
                    @Override
                    public void onCaptureStarted() {
                        tm[0] = SystemClock.elapsedRealtime();
                        // một khung: hết thời gian phơi + đọc cảm biến là rời máy được, không chờ máy xử lý xong JPEG.
                        // HDR nhiều khung: chưa biết chụp xong khung cuối lúc nào → chờ báo tiến độ xử lý hoặc ảnh về.
                        if (!ext) new Handler(Looper.getMainLooper()).postDelayed(free, 60 + Math.min(250, Math.max(expNs / 1_000_000L, 33)));
                    }

                    @Override
                    public void onCaptureProcessProgressed(int progress) {
                        free.run();
                    }

                    @Override
                    public void onCaptureSuccess(@NonNull ImageProxy img) {
                        byte[] jpg;
                        int rot;
                        try {
                            ByteBuffer b = img.getPlanes()[0].getBuffer();
                            b.rewind();
                            jpg = new byte[b.remaining()];
                            b.get(jpg);
                            rot = img.getImageInfo().getRotationDegrees();
                        } catch (Exception e) {
                            call.reject("Chụp lỗi: " + e.getMessage());
                            return;
                        } finally {
                            img.close(); // trả bộ đệm ngay để chụp tiếp được
                            inFlight.decrementAndGet();
                        }
                        tm[1] = SystemClock.elapsedRealtime();
                        free.run();
                        final byte[] fj = jpg;
                        final int fr = rot;
                        proc.execute(() -> process(call, fj, fr, aspect, mir, apply, stem, look, rev, use, lb, ln, ext, new long[] { t0, tm[0], tm[1], Math.round(zoomK * 1000) }, seen.get()));
                    }

                    @Override
                    public void onError(@NonNull ImageCaptureException e) {
                        inFlight.decrementAndGet();
                        call.reject("Chụp lỗi: " + e.getMessage());
                    }
                }
            );
        };
        // Lấy nét lại ngay trước khi chụp (vùng giữa, rộng) nếu người dùng không vừa chạm lấy nét / khoá AE-AF:
        // lấy nét liên tục của luồng xem trước hay dừng ở mức "gần nét" – nhất là khi phóng hoặc vật ở gần.
        Camera cm = camera;
        // Chỉ lấy nét lại khi khung xem đang chưa nét (đang quét / mất nét); đã nét thì bấm là chụp ngay.
        int afs = afState;
        boolean sharp = !(afs == CaptureResult.CONTROL_AF_STATE_PASSIVE_SCAN || afs == CaptureResult.CONTROL_AF_STATE_PASSIVE_UNFOCUSED
            || afs == CaptureResult.CONTROL_AF_STATE_ACTIVE_SCAN || afs == CaptureResult.CONTROL_AF_STATE_NOT_FOCUSED_LOCKED);
        // ống góc rộng và camera trước lấy nét cố định: chờ lấy nét chỉ làm trễ
        final boolean fixedFocus = front || zoomK < 0.95 || (cm != null && fixedLens(cm));
        if (focusing && !fixedFocus) {
            // vừa chạm lấy nét, máy còn đang chỉnh: chờ thêm chút xíu cho nét đúng chỗ chạm, quá 120 ms thì chụp luôn
            final Handler h = new Handler(Looper.getMainLooper());
            final long until = SystemClock.elapsedRealtime() + 120;
            h.post(new Runnable() {
                @Override
                public void run() {
                    if (focusing && SystemClock.elapsedRealtime() < until) h.postDelayed(this, 10);
                    else fire.run();
                }
            });
            return;
        }
        if (cm != null && !fixedFocus && !afLock && !sharp && System.currentTimeMillis() - tapAt > 3500) {
            AtomicBoolean done = new AtomicBoolean(false);
            Runnable once = () -> {
                if (done.compareAndSet(false, true)) fire.run();
            };
            try {
                MeteringPoint p = new SurfaceOrientedMeteringPointFactory(1f, 1f).createPoint(0.5f, 0.5f, 0.3f);
                ListenableFuture<FocusMeteringResult> f = cm
                    .getCameraControl()
                    .startFocusAndMetering(new FocusMeteringAction.Builder(p, FocusMeteringAction.FLAG_AF).setAutoCancelDuration(2, TimeUnit.SECONDS).build());
                f.addListener(once, ContextCompat.getMainExecutor(getContext()));
                new Handler(Looper.getMainLooper()).postDelayed(once, 300);
            } catch (Exception e) {
                once.run();
            }
        } else fire.run();
    }

    /** Ảnh nhỏ ngay lúc bấm, chép từ khung đang thấy (đã áp màu): người dùng thấy ảnh liền, không chờ xử lý bản đầy đủ. */
    private void quickThumb(CamRenderer r, java.util.concurrent.atomic.AtomicReference<float[]> seen) {
        final GLSurfaceView v = glView;
        if (v == null || r == null || r.rw < 8 || r.rh < 8) return;
        final int x = Math.max(0, r.rx), y = Math.max(0, r.ry), w = r.rw, h = r.rh;
        getActivity().runOnUiThread(() -> {
            try {
                android.graphics.Rect q = new android.graphics.Rect(x, y, Math.min(v.getWidth(), x + w), Math.min(v.getHeight(), y + h));
                float k = 640f / Math.max(w, h);
                if (thumbExec == null) thumbExec = fastThread("stl-thumb");
                final ExecutorService te = thumbExec;
                final Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), Bitmap.Config.ARGB_8888);
                android.view.PixelCopy.request(v, q, b, res -> {
                    if (res != android.view.PixelCopy.SUCCESS) {
                        b.recycle();
                        return;
                    }
                    te.execute(() -> {
                        try {
                            seen.set(cells(b));
                            JSObject o = new JSObject();
                            o.put("thumb", jpegUrl(b));
                            notifyListeners("thumb", o);
                        } finally {
                            b.recycle();
                        }
                    });
                }, new Handler(Looper.getMainLooper()));
            } catch (Exception ignored) {}
        });
    }

    // làm nét + đường sáng tối cho lượt vẽ ảnh chụp đang chạy (chỉ đụng tới từ luồng "proc")
    private float photoSharp = 0f;
    private float[] photoTone = null;

    private ExecutorService saveExec, thumbExec;   // nén + ghi ảnh đã áp màu (chạy gối đầu với ảnh kế tiếp) · ảnh nhỏ lúc bấm
    private final java.util.concurrent.Semaphore room = new java.util.concurrent.Semaphore(2);   // tối đa 2 ảnh đủ cỡ nằm trong bộ nhớ

    /** Luồng xử lý ảnh ưu tiên ngang luồng hiển thị: hệ thống xếp vào nhân mạnh thay vì nhân tiết kiệm pin. */
    private static ExecutorService fastThread(String name) {
        return Executors.newSingleThreadExecutor((job) -> new Thread(() -> {
            try {
                android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_DISPLAY);
            } catch (Exception ignored) {}
            job.run();
        }, name));
    }

    /** Rung phản hồi theo kiểu của hệ thống (không cần quyền rung): "shot" lúc chụp, còn lại là nấc nhẹ. */
    @PluginMethod
    public void haptic(PluginCall call) {
        buzz(call.getString("k", "tick"));
        call.resolve();
    }

    private void buzz(String k) {
        getActivity().runOnUiThread(() -> {
            try {
                int c = "shot".equals(k) ? (Build.VERSION.SDK_INT >= 30 ? android.view.HapticFeedbackConstants.CONFIRM : android.view.HapticFeedbackConstants.VIRTUAL_KEY)
                    : "lock".equals(k) ? android.view.HapticFeedbackConstants.LONG_PRESS : android.view.HapticFeedbackConstants.CLOCK_TICK;
                getBridge().getWebView().performHapticFeedback(c);
            } catch (Exception ignored) {}
        });
    }

    private static final int CW = 36, CH = 48;

    /** Độ sáng trung bình (0..1) từng ô của ảnh, lưới CW×CH. */
    static float[] cells(Bitmap b) {
        int w = b.getWidth(), h = b.getHeight();
        int[] px = new int[w * h];
        b.getPixels(px, 0, w, 0, 0, w, h);
        float[] o = new float[CW * CH];
        for (int j = 0; j < CH; j++) for (int i = 0; i < CW; i++) {
            int x0 = i * w / CW, x1 = Math.max(x0 + 1, (i + 1) * w / CW), y0 = j * h / CH, y1 = Math.max(y0 + 1, (j + 1) * h / CH);
            double a = 0;
            int n = 0;
            for (int y = y0; y < Math.min(h, y1); y++) for (int x = x0; x < Math.min(w, x1); x++) {
                int c = px[y * w + x];
                a += 0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255);
                n++;
            }
            o[j * CW + i] = n > 0 ? (float) (a / n / 255) : 0f;
        }
        return o;
    }

    /**
     * Đường sáng tối (9 nấc cộng thêm) đưa ảnh chụp "a" về gần khung xem "b" lúc bấm: máy dựng ảnh tĩnh gắt hơn khung xem
     * (tối bị dìm, sáng bị đẩy). Khớp theo phân vị nên tay lệch chút không sao; hai khung khác cảnh thì trả null (giữ nguyên).
     */
    static float[] matchTone(float[] a, float[] b) {
        int n = a.length;
        if (b == null || b.length != n) return null;
        double ma = 0, mb = 0, ab = 0, aa = 0, bb = 0;
        for (int i = 0; i < n; i++) {
            ma += a[i] / n;
            mb += b[i] / n;
        }
        for (int i = 0; i < n; i++) {
            ab += (a[i] - ma) * (b[i] - mb);
            aa += (a[i] - ma) * (a[i] - ma);
            bb += (b[i] - mb) * (b[i] - mb);
        }
        if (ab < 0.85 * Math.sqrt(aa * bb) || aa < 1e-4 * n || bb < 1e-4 * n) return null;   // gần như một màu (che ống kính, tường trơn): không đủ căn cứ
        float[] p = a.clone(), q = b.clone();
        java.util.Arrays.sort(p);
        java.util.Arrays.sort(q);
        float[] k = new float[9];
        boolean[] has = new boolean[9];
        boolean any = false;
        for (int i = 0; i < 9; i++) {
            float x = i / 8f;
            int c = 0, at = 0;
            for (float v : p) {
                if (v < x) at++;
                if (Math.abs(v - x) < 1 / 16f) c++;
            }
            if (c <= n / 100) continue;   // ảnh gần như không có điểm sáng cỡ này: nội suy từ nấc bên cạnh
            at = Math.min(n - 1, at);
            int lo = Math.max(0, at - n / 50), hi = Math.min(n, at + n / 50 + 1);
            double d = 0;
            for (int t = lo; t < hi; t++) d += q[t] - p[t];
            k[i] = (float) Math.max(-0.09, Math.min(0.09, d / (hi - lo))) * 0.85f;
            has[i] = true;
            any = true;
        }
        if (!any) return null;
        for (int i = 0; i < 9; i++) {
            if (has[i]) continue;
            int l = i, u = i;
            while (l >= 0 && !has[l]) l--;
            while (u < 9 && !has[u]) u++;
            k[i] = l < 0 ? k[u] : u > 8 ? k[l] : k[l] + (k[u] - k[l]) * (i - l) / (u - l);
        }
        k[0] *= 0.5f;   // giữ điểm đen và điểm trắng
        k[8] = Math.max(-0.03f, Math.min(0f, k[8] * 0.5f));
        for (int i = 1; i < 9; i++) k[i] = Math.max(k[i], k[i - 1] - 0.08f);   // nấc sau luôn sáng hơn nấc trước
        return k;
    }

    private static String jpegUrl(Bitmap b) {
        ByteArrayOutputStream tb = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, 80, tb);
        return "data:image/jpeg;base64," + Base64.encodeToString(tb.toByteArray(), Base64.NO_WRAP);
    }

    // Ba cảm biến sau của máy đích (Redmi K100 Pro Max), nhận ra bằng tiêu cự thật ghi trong EXIF:
    //   { tiêu cự mm, mức phóng gốc so với ống chính, diện tích điểm ảnh gộp (µm²) }
    //   góc rộng OV50M 1/2,88" f/2.4 17mm (0,61µm gộp 2×2) · chính HP5 1/1,56" f/1.68 24mm (0,5µm gộp 4×4) · tele JN5 1/2,76" f/3.0 120mm (0,64µm gộp 2×2)
    private static final double[][] LENS = { { 2.56, 17 / 24.0, 1.49 }, { 5.84, 1, 4.0 }, { 17.27, 5, 1.64 } };
    private static final String[] LENS_TEN = { "góc rộng", "chính", "tele" };

    /** Ảnh do ống nào chụp: 0 góc rộng, 1 chính, 2 tele, -1 không rõ (máy khác). */
    static int lensOf(double fl) {
        for (int i = 0; i < LENS.length; i++) if (Math.abs(fl - LENS[i][0]) < LENS[i][0] * 0.04) return i;
        return -1;
    }

    /** Cùng ISO nhưng điểm ảnh nhỏ hơn (tele, góc rộng) hoặc đang phóng số thì mỗi điểm nhận ít sáng hơn → nhiễu như ISO cao hơn bấy nhiêu lần. */
    static float isoGain(int lens, double zoom) {
        if (lens < 0) return 1f;
        double d = Math.max(1, zoom / LENS[lens][1]);
        return (float) Math.min(4, LENS[1][2] / LENS[lens][2] * d * d);
    }

    /** Độ mạnh khử nhiễu theo ISO của ảnh: ISO thấp thì thôi (máy đã xử lý sạch, làm nữa chỉ mất chi tiết). Không đọc được ISO → nhẹ. */
    static float noiseK(int iso) {
        if (iso <= 0) return 0.2f;
        return Math.max(0f, Math.min(1f, (iso - 320f) / 2400f));
    }

    /** Chuỗi EXIF Software: "STL <phiên bản app>" (lấy từ versionName của APK – CI đặt theo package.json). */
    static volatile String SW_TAG = "STL app";   // luôn > 4 byte: chuỗi nằm ngoài mục IFD

    @Override
    public void load() {
        super.load();
        try {
            String v = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName;
            if (v != null && !v.isEmpty()) SW_TAG = "STL " + v;
        } catch (Exception ignored) {}
    }

    /** Thêm EXIF Software = "STL x.y.z" (như tagStl trong js/image-io.js) để trình sửa nhận ra ảnh đã có tông nền + bộ màu. */
    static byte[] tagStl(byte[] j) {
        if (j.length < 4 || (j[0] & 0xff) != 0xff || (j[1] & 0xff) != 0xd8) return j;
        byte[] txt = (SW_TAG + "\0").getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        ByteBuffer t = ByteBuffer.allocate(26 + txt.length).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        t.put(new byte[] { 0x49, 0x49, 0x2a, 0x00 }).putInt(8).putShort((short) 1);
        t.putShort((short) 0x0131).putShort((short) 2).putInt(txt.length).putInt(26).putInt(0).put(txt);
        byte[] tiff = t.array();
        int len = 2 + 6 + tiff.length;
        int at = ((j[2] & 0xff) == 0xff && (j[3] & 0xff) == 0xe0) ? 4 + (((j[4] & 0xff) << 8) | (j[5] & 0xff)) : 2;
        byte[] o = new byte[j.length + 2 + len];
        System.arraycopy(j, 0, o, 0, at);
        int p = at;
        o[p++] = (byte) 0xff; o[p++] = (byte) 0xe1; o[p++] = (byte) (len >> 8); o[p++] = (byte) len;
        o[p++] = 'E'; o[p++] = 'x'; o[p++] = 'i'; o[p++] = 'f'; o[p++] = 0; o[p++] = 0;
        System.arraycopy(tiff, 0, o, p, tiff.length);
        p += tiff.length;
        System.arraycopy(j, at, o, p, j.length - at);
        return o;
    }

    private void process(PluginCall call, byte[] jpg, int rot, double aspect, boolean mir, boolean apply, String stem, String look, int rev, float[] prm, byte[] lb, int ln, boolean ext, long[] tm, float[] seen) {
        room.acquireUninterruptibly();
        final long tp = SystemClock.elapsedRealtime();
        boolean handed = false;
        Future<?> origJob = null;
        Bitmap src = null, up = null, out = null;
        try {
            // giải mã (ảnh quá lớn thì lấy mẫu 1/2 cho an toàn bộ nhớ)
            BitmapFactory.Options bo = new BitmapFactory.Options();
            bo.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(jpg, 0, jpg.length, bo);
            bo.inJustDecodeBounds = false;
            bo.inSampleSize = (long) bo.outWidth * bo.outHeight > 30_000_000L ? 2 : 1;
            bo.inPreferredConfig = Bitmap.Config.ARGB_8888;
            src = BitmapFactory.decodeByteArray(jpg, 0, jpg.length, bo);
            if (src == null) throw new Exception("không giải mã được ảnh");
            // xoay đứng → cắt giữa theo khung → lật nếu camera trước
            boolean side = rot % 180 != 0;
            int W = side ? src.getHeight() : src.getWidth(), H = side ? src.getWidth() : src.getHeight();
            int cw = W, ch = H;
            if ((double) W / H > aspect) cw = (int) Math.round(H * aspect);
            else ch = (int) Math.round(W / aspect);
            // khung chụp tính theo điểm màn hình nên lệch tỉ lệ vài phần nghìn: coi như trọn ảnh
            if (Math.abs(cw - W) <= W * 0.006 && Math.abs(ch - H) <= H * 0.006) {
                cw = W;
                ch = H;
            }
            int iso = 0, exRot = -1, lens = -1;
            double expo = 0;
            try {
                android.media.ExifInterface ex = new android.media.ExifInterface(new java.io.ByteArrayInputStream(jpg));
                iso = ex.getAttributeInt(android.media.ExifInterface.TAG_ISO_SPEED_RATINGS, 0);
                expo = ex.getAttributeDouble(android.media.ExifInterface.TAG_EXPOSURE_TIME, 0);
                lens = lensOf(ex.getAttributeDouble(android.media.ExifInterface.TAG_FOCAL_LENGTH, 0));
                int eo = ex.getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 0);
                exRot = eo == 6 ? 90 : eo == 3 ? 180 : eo == 8 ? 270 : eo == 1 ? 0 : -1;
            } catch (Exception ignored) {}
            final boolean whole = !mir && cw == W && ch == H && bo.inSampleSize == 1 && exRot == rot;   // không cắt, không lật: bản gốc = đúng file của camera
            up = Bitmap.createBitmap(cw, ch, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(up);
            Matrix m = new Matrix();
            m.postRotate(rot);
            // sau khi xoay, đưa ảnh về gốc (0,0) rồi dời để lấy phần giữa
            float[] pts = { 0, 0, src.getWidth(), src.getHeight() };
            m.mapPoints(pts);
            m.postTranslate(-Math.min(pts[0], pts[2]) - (W - cw) / 2, -Math.min(pts[1], pts[3]) - (H - ch) / 2);
            if (mir) m.postScale(-1, 1, cw / 2f, 0);
            // chỉ xoay 90° và dời số điểm nguyên: chép thẳng điểm ảnh, không cần lọc (nhanh hơn, không mềm ảnh)
            cv.drawBitmap(src, m, null);
            src.recycle();
            src = null;
            final long tDec = SystemClock.elapsedRealtime();

            File dir = new File(getContext().getCacheDir(), "cam");
            if (!dir.exists()) dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 120000) f.delete();
            long t = System.currentTimeMillis();
            // khử nhiễu gộp chung một lượt GPU với áp màu
            prm = prm.clone();
            if (prm.length > 17 && prm[17] > 0f) prm[17] = noiseK(Math.round(iso * isoGain(lens, tm[3] / 1000.0)));
            if (prm.length > 17 && prm[17] < 0.02f) prm[17] = 0f;
            // ảnh một khung luôn qua GPU (làm nét + khớp sáng tối với khung xem) dù không chọn màu; ảnh của chế độ hãng đã được xử lý sẵn
            final boolean run = apply || !ext;
            float[] kv = null;
            if (!ext && seen != null) {
                try {
                    float[] flat = prm.clone();
                    if (flat.length > 17) flat[17] = 0f;
                    // lấy thưa rồi thu nhỏ: đủ cho độ sáng từng ô mà không phải đọc hết 12 triệu điểm
                    float k = 640f / Math.max(cw, ch);
                    Bitmap s0 = Bitmap.createScaledBitmap(up, Math.max(1, Math.round(cw * k)), Math.max(1, Math.round(ch * k)), false);
                    Bitmap s1 = shrink(s0, 160);
                    Bitmap s2 = gpuApply(s1, flat, lb, ln);
                    if (s2 != null) {
                        kv = matchTone(cells(s2), seen);
                        s2.recycle();
                    }
                    s1.recycle();
                    if (s0 != up) s0.recycle();
                } catch (Exception ignored) {}
            }
            File origF = new File(dir, "O_" + t + ".jpg");
            if (whole) {
                try (FileOutputStream fo = new FileOutputStream(origF)) {
                    fo.write(jpg);
                }
            } else if (run) {
                // nén bản gốc ở luồng khác trong lúc áp màu (cả hai chỉ đọc "up")
                final Bitmap base = up;
                if (encExec == null) encExec = fastThread("stl-orig");
                origJob = encExec.submit(() -> {
                    try (FileOutputStream fo = new FileOutputStream(origF)) {
                        base.compress(Bitmap.CompressFormat.JPEG, 95, fo);
                    }
                    return null;
                });
            }
            JSObject res = new JSObject();
            res.put("orig", fileUrl(origF));
            res.put("ext", ext);

            boolean colored = !apply;
            out = up;
            if (run) {
                photoSharp = ext ? 0f : 1.2f;
                photoTone = kv;
                Bitmap g;
                try {
                    g = gpuApply(up, prm, lb, ln);
                } finally {
                    photoSharp = 0f;
                    photoTone = null;
                }
                if (g != null) {
                    out = g;
                    colored = true;
                }   // "up" còn đang được nén: giải phóng ở cuối
            }
            res.put("rev", rev);
            res.put("colored", colored);   // false: GPU không áp được màu, ảnh lưu là ảnh gốc
            final String name = stem + (colored && !look.isEmpty() ? "_" + look : "") + ".jpg";
            final long tGpu = SystemClock.elapsedRealtime();
            // nén và ghi ở luồng khác: ảnh kế tiếp được xử lý ngay, bấm liên tiếp không phải xếp hàng
            final Bitmap fUp = up, fOut = out;
            final Future<?> fOrig = origJob;
            final int fIso = iso, fLens = lens;
            final double fExpo = expo;
            if (saveExec == null) saveExec = fastThread("stl-save");
            saveExec.execute(() -> store(call, fOut, fUp, fOrig, origF, dir, t, name, apply, whole, res, new long[] { tm[0], tm[1], tm[2], tp, tDec, tGpu }, fIso, fLens, fExpo));
            handed = true;
        } catch (OutOfMemoryError e) {
            call.reject("Không đủ bộ nhớ để xử lý ảnh");
        } catch (Exception e) {
            call.reject("Lưu ảnh lỗi: " + e.getMessage());
        } finally {
            if (src != null) src.recycle();
            if (!handed) {
                // lỗi giữa chừng: không giải phóng ảnh khi luồng nén còn đang đọc
                if (origJob != null) {
                    try {
                        origJob.get();
                    } catch (Exception ignored) {}
                }
                if (up != null && up != out) up.recycle();
                if (out != null) out.recycle();
                room.release();
            }
            if (capture == null && inFlight.get() <= 0) gpuRelease();   // camera đã đóng: không giữ GPU
        }
    }

    /** Khâu cuối của một ảnh: nén JPEG, ghi vào Thư viện, báo phần web. Chạy ở luồng "stl-save". */
    private void store(PluginCall call, Bitmap out, Bitmap up, Future<?> origJob, File origF, File dir, long t, String name, boolean apply, boolean whole, JSObject res, long[] tm, int iso, int lens, double expo) {
        final long tp = tm[3], tDec = tm[4], tGpu = tm[5], ts = SystemClock.elapsedRealtime();
        try {
            byte[] enc;
            long tEnc;
            {
                ByteArrayOutputStream bs = new ByteArrayOutputStream(1 << 22);
                if (!out.compress(Bitmap.CompressFormat.JPEG, 95, bs)) throw new Exception("không nén được ảnh");
                enc = bs.toByteArray();
                tEnc = SystemClock.elapsedRealtime();
                if (origJob == null && !whole) {
                    try (FileOutputStream fo = new FileOutputStream(origF)) {
                        fo.write(enc);
                    }
                }
                if (apply && out != up) enc = tagStl(enc);
            }
            boolean saved = false;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/STL");
                v.put(MediaStore.Images.Media.IS_PENDING, 1);
                android.content.ContentResolver cr = getContext().getContentResolver();
                Uri uri = null;
                try {
                    uri = cr.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                    if (uri != null) {
                        try (OutputStream os = cr.openOutputStream(uri)) {
                            if (os == null) throw new java.io.IOException("không mở được tệp");
                            os.write(enc);
                        }
                        v.clear();
                        v.put(MediaStore.Images.Media.IS_PENDING, 0);
                        if (cr.update(uri, v, null, null) < 1) throw new java.io.IOException("Thư viện không nhận ảnh");
                        saved = true;
                    }
                } catch (Exception e) {
                    // không để lại ảnh dở trong Thư viện; bên dưới trả ảnh cho phần web lưu lại
                    if (uri != null) {
                        try {
                            cr.delete(uri, null, null);
                        } catch (Exception ignored) {}
                    }
                }
            }
            if (!saved) {
                // Android 9 trở xuống, hoặc Thư viện từ chối: trả về để phần web lưu (đã có đường xin quyền ở StlNative)
                File outF = new File(dir, "S_" + t + ".jpg");
                try (FileOutputStream fo = new FileOutputStream(outF)) {
                    fo.write(enc);
                }
                res.put("out", fileUrl(outF));
            }
            res.put("saved", saved);
            float s = 160f / Math.max(out.getWidth(), out.getHeight());
            Bitmap th = Bitmap.createScaledBitmap(out, Math.max(1, Math.round(out.getWidth() * s)), Math.max(1, Math.round(out.getHeight() * s)), true);
            res.put("thumb", jpegUrl(th));
            th.recycle();
            if (origJob != null) origJob.get();
            // thời gian từng khâu (mili giây) – xem ở bảng Ống kính của máy
            long te = SystemClock.elapsedRealtime();
            JSObject ms = new JSObject();
            ms.put("wait", tm[1] - tm[0]);
            ms.put("shot", tm[2] - tm[1]);
            ms.put("queue", tp - tm[2]);
            ms.put("proc", te - tp);
            ms.put("dec", tDec - tp);   // giải mã + xoay
            ms.put("gpu", tGpu - tDec);
            ms.put("enc", tEnc - ts);
            ms.put("write", te - tEnc);
            ms.put("fps", fast ? 60 : 30);
            ms.put("iso", iso);
            ms.put("expo", expo);
            ms.put("lens", lens < 0 ? "" : LENS_TEN[lens]);
            ms.put("w", out.getWidth());
            ms.put("h", out.getHeight());
            res.put("ms", ms);
            call.resolve(res);
        } catch (OutOfMemoryError e) {
            call.reject("Không đủ bộ nhớ để xử lý ảnh");
        } catch (Exception e) {
            call.reject("Lưu ảnh lỗi: " + e.getMessage());
        } finally {
            // không giải phóng ảnh khi luồng nén bản gốc còn đang đọc
            if (origJob != null) {
                try {
                    origJob.get();
                } catch (Exception ignored) {}
            }
            if (up != out) up.recycle();
            out.recycle();
            room.release();
        }
    }

    private String fileUrl(File f) {
        return getBridge().getLocalUrl() + "/_capacitor_file_" + f.getAbsolutePath();
    }

    // Ngữ cảnh OpenGL ngoài màn hình + shader cho ảnh chụp: dựng một lần khi mở máy ảnh rồi dùng lại
    // (biên dịch shader tốn hàng trăm ms trên nhiều máy). Chỉ đụng tới từ luồng "proc".
    private EGLDisplay gDpy = EGL14.EGL_NO_DISPLAY;
    private EGLContext gCtx = EGL14.EGL_NO_CONTEXT;
    private EGLSurface gSurf = EGL14.EGL_NO_SURFACE;
    private int gProg = 0;

    private void warmGpu() {
        if (proc == null) proc = fastThread("stl-proc");
        proc.execute(() -> {
            try {
                if (!gpuInit()) gpuRelease();
            } catch (Throwable e) {
                gpuRelease();
            }
        });
    }

    private boolean gpuInit() {
        if (gProg != 0) return EGL14.eglMakeCurrent(gDpy, gSurf, gSurf, gCtx);
        EGLDisplay d = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
        int[] ver = new int[2];
        if (!EGL14.eglInitialize(d, ver, 0, ver, 1)) return false;
        gDpy = d;
        int[] attr = { EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT, EGL14.EGL_NONE };
        android.opengl.EGLConfig[] cfg = new android.opengl.EGLConfig[1];
        int[] num = new int[1];
        if (!EGL14.eglChooseConfig(gDpy, attr, 0, cfg, 0, 1, num, 0) || num[0] < 1) return false;
        gCtx = EGL14.eglCreateContext(gDpy, cfg[0], EGL14.EGL_NO_CONTEXT, new int[] { EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE }, 0);
        gSurf = EGL14.eglCreatePbufferSurface(gDpy, cfg[0], new int[] { EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE }, 0);
        if (gCtx == EGL14.EGL_NO_CONTEXT || gSurf == EGL14.EGL_NO_SURFACE || !EGL14.eglMakeCurrent(gDpy, gSurf, gSurf, gCtx)) return false;
        String fs = CamRenderer.FS.replace("#extension GL_OES_EGL_image_external : require\n", "").replace("samplerExternalOES", "sampler2D");
        String vs = "attribute vec2 aPos; varying vec2 vUv;\n" + "void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }";
        gProg = linkProgram(vs, fs);
        return gProg != 0;
    }

    private void gpuRelease() {
        if (gDpy != EGL14.EGL_NO_DISPLAY) {
            EGL14.eglMakeCurrent(gDpy, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
            if (gSurf != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(gDpy, gSurf);
            if (gCtx != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(gDpy, gCtx);
            EGL14.eglTerminate(gDpy);
        }
        gDpy = EGL14.EGL_NO_DISPLAY;
        gCtx = EGL14.EGL_NO_CONTEXT;
        gSurf = EGL14.EGL_NO_SURFACE;
        gProg = 0;
    }

    /** Áp shader màu lên ảnh đủ độ phân giải; lỗi trên ngữ cảnh giữ sẵn (vd. hệ thống thu hồi GPU) thì dựng lại và thử thêm một lần. */
    private Bitmap gpuApply(Bitmap img, float[] prm, byte[] lb, int ln) {
        boolean reused = gProg != 0;
        Bitmap o = gpuRun(img, prm, lb, ln);
        if (o == null) {
            gpuRelease();
            if (reused) {
                o = gpuRun(img, prm, lb, ln);
                if (o == null) gpuRelease();
            }
        }
        return o;
    }

    /** Vẽ theo từng dải để không vượt giới hạn GPU. null = lỗi. */
    private Bitmap gpuRun(Bitmap img, float[] prm, byte[] lb, int ln) {
        try {
            if (!gpuInit()) return null;
            final int prog = gProg;
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 4);

            int W = img.getWidth(), H = img.getHeight();
            int[] mx = new int[1];
            GLES20.glGetIntegerv(GLES20.GL_MAX_TEXTURE_SIZE, mx, 0);
            if (W > mx[0] || H > mx[0]) return null;

            int[] tex = new int[8];
            GLES20.glGenTextures(8, tex, 0);
            texParams(tex[0]);
            GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, img, 0);
            texParams(tex[1]);
            boolean hasLut = lb != null && ln > 1 && lb.length >= ln * ln * ln * 3;
            if (hasLut) {
                GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1);
                GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGB, ln * ln, ln, 0, GLES20.GL_RGB, GLES20.GL_UNSIGNED_BYTE, ByteBuffer.wrap(lb));
            }
            int SH = Math.max(1, Math.min(H, Math.min(mx[0], 1024)));
            texParams(tex[2]);
            GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, W, SH, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
            int[] fb = new int[1];
            GLES20.glGenFramebuffers(1, fb, 0);
            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fb[0]);
            GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, tex[2], 0);
            if (GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER) != GLES20.GL_FRAMEBUFFER_COMPLETE) return null;

            GLES20.glUseProgram(prog);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tex[0]);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uCam"), 0);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE1);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tex[1]);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uLut"), 1);
            // ảnh bitmap: hàng trên cùng ở t = 0 → lật trục dọc (giống ma trận của SurfaceTexture)
            float[] flip = { 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1 };
            GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uST"), 1, false, flip, 0);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uRot"), 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uMirror"), 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uN"), Math.max(2, ln));
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uHasLut"), hasLut ? 1f : 0f);
            String[] un = { "uExposure", "uContrast", "uHighlights", "uShadows", "uSaturation", "uTemp", "uSkinGuard", "uIntensity" };
            for (int i = 0; i < un.length; i++) GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, un[i]), prm[i]);
            // kết cấu + tông da (cùng công thức khung xem); ảnh nhỏ S1/S2 thu nhỏ trên CPU theo cạnh dài 480 / 120
            float soft = prm.length > 8 ? prm[8] : 0f, glow = prm.length > 9 ? prm[9] : 0f;
            boolean small = soft > 0f || glow > 0f;
            int s1w = 1, s1h = 1, s2w = 1, s2h = 1;
            if (small) {
                Bitmap b1 = shrink(img, 480), b2 = shrink(b1, 120);
                s1w = b1.getWidth(); s1h = b1.getHeight(); s2w = b2.getWidth(); s2h = b2.getHeight();
                GLES20.glActiveTexture(GLES20.GL_TEXTURE2);
                texParams(tex[3]);
                GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, b1, 0);
                GLES20.glActiveTexture(GLES20.GL_TEXTURE3);
                texParams(tex[4]);
                GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, b2, 0);
                if (b1 != img) b1.recycle();
                b2.recycle();
            }
            GLES20.glUseProgram(prog);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE2);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, small ? tex[3] : 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uS1"), 2);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE3);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, small ? tex[4] : 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uS2"), 3);
            GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uSST"), 1, false, flip, 0);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uT1"), 1f / s1w, 1f / s1h);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uT2"), 1f / s2w, 1f / s2h);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSoft"), soft);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uGlow"), glow);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uGrain"), prm.length > 10 ? prm[10] : 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uGrainCell"), Math.max(1.2f, Math.min(W, H) / 1100f));
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSkinK"), prm.length > 11 ? prm[11] : 0f);
            if (prm.length > 15) GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uSkinT"), prm[12], prm[13], prm[14], prm[15]);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uBase"), prm.length > 16 ? prm[16] : 0f);
            // bản 1/4 cho khử nhiễu (thu nhỏ = lấy trung bình → nhiễu giảm ~4 lần)
            float cnr = prm.length > 17 ? prm[17] : 0f;
            int cw4 = 1, ch4 = 1;
            if (cnr > 0f) {
                Bitmap b4 = shrink(img, Math.max(256, Math.max(W, H) / 4));
                cw4 = b4.getWidth(); ch4 = b4.getHeight();
                GLES20.glActiveTexture(GLES20.GL_TEXTURE4);
                texParams(tex[5]);
                GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, b4, 0);
                b4.recycle();
                GLES20.glUseProgram(prog);
            }
            GLES20.glActiveTexture(GLES20.GL_TEXTURE4);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, cnr > 0f ? tex[5] : 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uCN"), 4);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uTC"), 1f / cw4, 1f / ch4);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uCNR"), cnr);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uTx"), 1f / W, 1f / H);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uPS"), photoSharp);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uPR"), Math.max(1f, Math.min(W, H) / 1400f));
            GLES20.glUniform1fv(GLES20.glGetUniformLocation(prog, "uKv"), 9, photoTone != null ? photoTone : new float[9], 0);
            // Icam – kết cấu: bản thu nhỏ cạnh dài 256 (+ lọc 5 điểm) ≈ làm mờ bán kính 4/1100 cạnh ảnh, như trình sửa
            float det = prm.length > 25 && prm[18] > 0f && prm[25] < 0.5f ? Math.min(1f, prm[18]) : 0f;
            int dw = 1, dh = 1;
            if (det > 0f) {
                Bitmap bd = shrink(img, 256);
                dw = bd.getWidth(); dh = bd.getHeight();
                GLES20.glActiveTexture(GLES20.GL_TEXTURE6);
                texParams(tex[7]);
                GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bd, 0);
                bd.recycle();
                GLES20.glUseProgram(prog);
            }
            GLES20.glActiveTexture(GLES20.GL_TEXTURE6);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, det > 0f ? tex[7] : 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uD"), 6);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uTD"), 1f / dw, 1f / dh);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uDet"), det);
            // Icam: lưới theo vùng + độ sáng chung tính từ chính ảnh chụp (như trình sửa)
            float ik = prm.length > 24 ? prm[18] : 0f;
            int[] gd = { 1, 1 };
            float[] key = { -3.2f, -0.5f };
            if (ik > 0f) {
                byte[] grid = toneGrid(img, gd, key);
                if (prm.length > 27) {   // chụp lúc đang khoá: giữ độ sáng chung của khung xem
                    key[0] = prm[26];
                    key[1] = prm[27];
                }
                GLES20.glActiveTexture(GLES20.GL_TEXTURE5);
                nearest(tex[6]);
                GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1);
                GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, gd[0], gd[1], 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, ByteBuffer.wrap(grid));
                GLES20.glUseProgram(prog);
            }
            GLES20.glActiveTexture(GLES20.GL_TEXTURE5);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, ik > 0f ? tex[6] : 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTG"), 5);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uTGN"), gd[0], gd[1]);
            if (ik > 0f) {
                float im = prm.length > 25 ? prm[25] : 0f;
                GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uTK"), ik, keyShift(key[0], prm[24], im, key[1]), icomp(prm[19], key[0], key[1], prm[24], im), key[0]);
                GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uTM"), im);
                GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uTCo"), prm[20], prm[21], prm[22], prm[23]);
            } else {
                GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uTK"), 0f, 0f, 0f, 0f);
                GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uTM"), 0f);
                GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uTCo"), 0f, 1f, 0f, 0f);
            }
            FloatBuffer q = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            q.put(new float[] { -1, -1, 1, -1, -1, 1, 1, 1 }).position(0);
            int aPos = GLES20.glGetAttribLocation(prog, "aPos");
            GLES20.glEnableVertexAttribArray(aPos);
            GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, q);
            int uCrop = GLES20.glGetUniformLocation(prog, "uCrop");

            ByteBuffer all = ByteBuffer.allocateDirect(W * H * 4).order(ByteOrder.nativeOrder());
            GLES20.glPixelStorei(GLES20.GL_PACK_ALIGNMENT, 1);
            for (int y = 0; y < H; y += SH) {
                int h = Math.min(SH, H - y);
                GLES20.glViewport(0, 0, W, h);
                GLES20.glUniform4f(uCrop, 0f, (float) y / H, 1f, (float) h / H);
                GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
                all.position(y * W * 4);
                GLES20.glReadPixels(0, 0, W, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, all);
            }
            if (GLES20.glGetError() != GLES20.GL_NO_ERROR) return null;
            all.position(0);
            Bitmap out = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
            out.copyPixelsFromBuffer(all);
            GLES20.glDeleteFramebuffers(1, fb, 0);
            GLES20.glDeleteTextures(8, tex, 0);
            return out;
        } catch (Throwable e) {
            return null; // lỗi GPU → lưu bản chưa áp màu còn hơn mất ảnh
        }
    }

    /** Thu nhỏ ảnh tới cạnh dài ≤ max, mỗi lần một nửa (lọc song tuyến) để không răng cưa. */
    private static Bitmap shrink(Bitmap b, int max) {
        Bitmap cur = b;
        while (Math.max(cur.getWidth(), cur.getHeight()) > max) {
            float k = Math.max(0.5f, (float) max / Math.max(cur.getWidth(), cur.getHeight()));
            Bitmap n = Bitmap.createScaledBitmap(cur, Math.max(1, Math.round(cur.getWidth() * k)), Math.max(1, Math.round(cur.getHeight() * k)), true);
            if (cur != b) cur.recycle();
            cur = n;
        }
        return cur == b ? Bitmap.createBitmap(b) : cur;
    }

    private static void nearest(int id) {
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, id);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_NEAREST);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_NEAREST);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
    }

    // ---------- Icam (chép công thức của js/icam.js) ----------
    private static float sm(float a, float b, float x) {
        float t = Math.min(1f, Math.max(0f, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
    }

    /** Dịch sáng chung (stop). Như keyShift của js/icam.js: Icam kéo sáng cảnh tối hơn −3,7, hạ cảnh sáng hơn −2,7;
     *  mode 1 (Xs) kéo nửa quãng về log2(0.2) như Icam bản 1.6. */
    static float keyShift(float key, float tone, float mode, float hi) {
        if (mode > 0.5f) {
            float mid = (float) (Math.log(0.2) / Math.log(2));
            float k = (mid - key) * 0.5f * (0.35f + 0.65f * sm(-8f, -5.5f, key));
            return Math.max(-0.4f, Math.min(0.8f, k)) + 0.35f * tone;
        }
        float sil = 1f - 0.5f * sm(-1.5f, -0.3f, hi) * sm(-4.5f, -5.5f, key);
        float k = Math.max(0f, -3.7f - key) * 0.9f * (0.35f + 0.65f * sm(-8f, -5.5f, key)) * sil + Math.min(0f, -2.7f - key) * 0.7f * (1f - sm(-2.0f, -1.5f, key));
        return Math.max(-0.5f, Math.min(0.8f, k)) + 0.35f * tone;
    }

    /** Độ nén theo vùng (âm = giãn). Như compFor của js/icam.js: Icam nén khi ngược sáng, giãn cảnh ban ngày phẳng;
     *  mode 1 (Xs) nén đều. */
    static float icomp(float comp, float key, float hi, float tone, float mode) {
        if (mode > 0.5f) return Math.max(0.05f, Math.min(0.6f, comp + 0.2f * tone));
        float x = hi - key;
        float c = comp * sm(3.3f, 4.0f, x) * (1f - 0.5f * sm(4.5f, 5.5f, x)) - 0.1f * (1f - sm(2.0f, 2.8f, x)) * sm(-5.5f, -4f, key) * (1f - sm(-2.0f, -1.5f, key));
        return Math.max(-0.4f, Math.min(0.6f, c + 0.2f * tone));
    }

    private static final float[] LIN = new float[256];
    static {
        for (int i = 0; i < 256; i++) {
            double v = i / 255.0;
            LIN[i] = (float) (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
        }
    }

    /**
     * Lưới theo vùng của ảnh chụp (y hệt toneGrid của js/icam.js): cạnh dài 48 ô, 8×8 điểm mỗi ô.
     * Trả về RGBA8 (hàng trên cùng trước) + độ sáng chung (log2) ở out[0].
     */
    private static byte[] toneGrid(Bitmap img, int[] dim, float[] keyOut) {
        final int CELL = 8, cells = 48;
        int W = img.getWidth(), H = img.getHeight();
        float s = (float) cells / Math.max(W, H);
        int gw = Math.max(2, Math.round(W * s)), gh = Math.max(2, Math.round(H * s));
        int pw = gw * CELL, ph = gh * CELL, n = gw * gh;
        Bitmap b1 = shrink(img, Math.max(pw, ph) * 2);
        Bitmap b = Bitmap.createScaledBitmap(b1, pw, ph, true);
        if (b1 != b) b1.recycle();
        int[] px = new int[pw * ph];
        b.getPixels(px, 0, pw, 0, 0, pw, ph);
        if (b != img) b.recycle();
        float[] L = new float[n], U = new float[n], V = new float[n], WN = new float[n], S = new float[n], all = new float[pw * ph];
        for (int y = 0; y < ph; y++) for (int x = 0; x < pw; x++) {
            int c = px[y * pw + x];
            float r = LIN[(c >> 16) & 255], g = LIN[(c >> 8) & 255], bl = LIN[c & 255];
            float Y = 0.229f * r + 0.6917f * g + 0.0793f * bl;
            float l = (float) (Math.log(Math.max(Y, 1f / 16384f)) / Math.log(2));
            int k = (y / CELL) * gw + (x / CELL);
            all[y * pw + x] = l;
            L[k] += l;
            float sum = r + g + bl, mx = Math.max(r, Math.max(g, bl)), mn = Math.min(r, Math.min(g, bl));
            if (sum > 1e-4f) {
                float u = (r - g) / sum, v = (bl - g) / sum;
                float wn = (float) Math.exp(-(u * u + v * v) / (2 * 0.04f * 0.04f)) * sm(0.02f, 0.08f, Y) * (1 - sm(0.9f, 0.99f, mx));
                U[k] += wn * u; V[k] += wn * v; WN[k] += wn;
                S[k] += Y > 0.01f ? (mx - mn) / mx : 0;
            }
        }
        int per = CELL * CELL;
        for (int k = 0; k < n; k++) {
            L[k] /= per; S[k] /= per;
            float conf = Math.min(1f, WN[k] / (per * 0.25f));
            U[k] = WN[k] > 1e-6f ? U[k] / WN[k] * conf : 0;
            V[k] = WN[k] > 1e-6f ? V[k] / WN[k] * conf : 0;
        }
        float[] Lm = blur(L, gw, gh), Um = blur(blur(U, gw, gh), gw, gh), Vm = blur(blur(V, gw, gh), gw, gh), Sm = blur(S, gw, gh);
        byte[] data = new byte[n * 4];
        for (int k = 0; k < n; k++) {
            data[k * 4] = q8((Lm[k] + 14) / 16);
            data[k * 4 + 1] = q8(0.5f + Um[k] * 4);
            data[k * 4 + 2] = q8(0.5f + Vm[k] * 4);
            data[k * 4 + 3] = q8(Sm[k]);
        }
        java.util.Arrays.sort(all);
        int a0 = (int) (all.length * 0.02), a1 = (int) (all.length * 0.98);
        double sum = 0;
        for (int i = a0; i < a1; i++) sum += all[i];
        keyOut[0] = a1 > a0 ? (float) (sum / (a1 - a0)) : all[all.length / 2];
        keyOut[1] = all[Math.min(all.length - 1, (int) (all.length * 0.97))];
        dim[0] = gw;
        dim[1] = gh;
        return data;
    }

    private static byte q8(float v) {
        return (byte) Math.round(Math.min(1f, Math.max(0f, v)) * 255f);
    }

    private static float[] blur(float[] a, int w, int h) {
        float[] t = new float[a.length], o = new float[a.length];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            float s = 0, k = 0;
            for (int d = -1; d <= 1; d++) {
                int xx = x + d;
                if (xx < 0 || xx >= w) continue;
                float f = d != 0 ? 1 : 2;
                s += a[y * w + xx] * f;
                k += f;
            }
            t[y * w + x] = s / k;
        }
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            float s = 0, k = 0;
            for (int d = -1; d <= 1; d++) {
                int yy = y + d;
                if (yy < 0 || yy >= h) continue;
                float f = d != 0 ? 1 : 2;
                s += t[yy * w + x] * f;
                k += f;
            }
            o[y * w + x] = s / k;
        }
        return o;
    }

    private static void texParams(int id) {
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, id);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
    }

    private static int linkProgram(String vs, String fs) {
        int[] ok = new int[1];
        int v = GLES20.glCreateShader(GLES20.GL_VERTEX_SHADER);
        GLES20.glShaderSource(v, vs);
        GLES20.glCompileShader(v);
        int f = GLES20.glCreateShader(GLES20.GL_FRAGMENT_SHADER);
        GLES20.glShaderSource(f, fs);
        GLES20.glCompileShader(f);
        GLES20.glGetShaderiv(f, GLES20.GL_COMPILE_STATUS, ok, 0);
        if (ok[0] == 0) return 0;
        int p = GLES20.glCreateProgram();
        GLES20.glAttachShader(p, v);
        GLES20.glAttachShader(p, f);
        GLES20.glLinkProgram(p);
        GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0);
        return ok[0] == 0 ? 0 : p;
    }

    // ---------- khung hình nhỏ cho phần web ----------

    private long lastMeterAt = 0;

    private void analyze(@NonNull ImageProxy img) {
        try {
            long now = System.currentTimeMillis();
            if (now - lastMeterAt >= 400) {
                lastMeterAt = now;
                meter(img);
            }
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

    /**
     * Đo sáng cho "Sáng tự động": trung vị độ sáng (thang 0..1, cùng công thức bản web) của phần đang thấy trong khung.
     * Đọc thẳng từ bộ đệm RGBA, lấy thưa ~3000 điểm – không tạo ảnh, không gửi ảnh qua cầu nối.
     */
    private void meter(ImageProxy img) {
        CamRenderer r = renderer;
        if (r == null || r.rw <= 0 || r.rh <= 0) return;
        // kênh Y (độ sáng) của YUV – không cần đổi sang RGB
        ImageProxy.PlaneProxy pl = img.getPlanes()[0];
        ByteBuffer buf = pl.getBuffer();
        int rs = pl.getRowStride(), ps = pl.getPixelStride(), W = img.getWidth(), H = img.getHeight();
        // tỉ lệ khung (đứng) → theo hướng bộ đệm
        boolean side = img.getImageInfo().getRotationDegrees() % 180 != 0;
        float A = side ? (float) r.rh / r.rw : (float) r.rw / r.rh, F = (float) W / H;
        int cw = W, ch = H;
        if (F > A) cw = Math.round(H * A);
        else ch = Math.round(W / A);
        int x0 = (W - cw) / 2, y0 = (H - ch) / 2, step = Math.max(1, (int) Math.sqrt((double) cw * ch / 3000));
        int[] hist = new int[256];
        int n = 0;
        for (int y = y0; y < y0 + ch; y += step) for (int x = x0; x < x0 + cw; x += step) {
            hist[buf.get(y * rs + x * ps) & 255]++;
            n++;
        }
        int acc = 0, med = -1, hi = 255;
        for (int i = 0; i < 256; i++) {
            acc += hist[i];
            if (med < 0 && acc >= n / 2) med = i;
            if (acc >= n * 9 / 10) {
                hi = i;
                break;
            }
        }
        // Icam: độ sáng chung (trung bình log2 độ sáng tuyến tính, bỏ 2% tối nhất / sáng nhất), làm mượt theo thời gian
        {
            int lo = n / 50, top = n - n / 50, c = 0;
            double sum = 0;
            int cnt = 0;
            for (int i = 0; i < 256 && c < top; i++) {
                int a = Math.max(c, lo), b = Math.min(c + hist[i], top);
                if (b > a) {
                    sum += (b - a) * Math.log(Math.max(LIN[i], 1f / 16384f)) / Math.log(2);
                    cnt += b - a;
                }
                c += hist[i];
            }
            if (cnt > 0 && !r.hold) {
                float k = (float) (sum / cnt);
                r.iKey = Math.abs(k - r.iKey) > 1.5f ? k : r.iKey + (k - r.iKey) * 0.35f;
            }
            // vùng sáng: phân vị 97%
            int c97 = 0, at97 = 255;
            for (int i = 0; i < 256; i++) {
                c97 += hist[i];
                if (c97 >= n * 0.97) {
                    at97 = i;
                    break;
                }
            }
            float h97 = (float) (Math.log(Math.max(LIN[at97], 1f / 16384f)) / Math.log(2));
            if (!r.hold) r.iHi = Math.abs(h97 - r.iHi) > 1.5f ? h97 : r.iHi + (h97 - r.iHi) * 0.35f;
        }
        // chống cháy: tỉ lệ điểm đã chạm trần (Y ≥ 250) và phân vị 99% – để hạ phơi sáng phần cứng khi vùng sáng bị cắt
        int clip = 0;
        for (int i = 250; i < 256; i++) clip += hist[i];
        int c99 = 0, at99 = 255;
        for (int i = 0; i < 256; i++) {
            c99 += hist[i];
            if (c99 >= n * 0.99) {
                at99 = i;
                break;
            }
        }
        JSObject d = new JSObject();
        d.put("med", Math.max(0, med) / 255.0);
        d.put("hi", hi / 255.0);
        d.put("clip", n > 0 ? (double) clip / n : 0.0);
        d.put("p99", at99 / 255.0);
        notifyListeners("meter", d);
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
        // chưa có khung hoặc khung đã cũ (lâu không ai hỏi): trả rỗng, phần web hỏi lại sẽ có khung mới
        if (b == null || System.currentTimeMillis() - lastFrameAt > 1500) {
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
        // thông số chi tiết để chỉnh theo đúng máy (bảng Ống kính → Sao chép thông số)
        try {
            StringBuilder b = new StringBuilder();
            float[] ap = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES);
            b.append("f=").append(java.util.Arrays.toString(fl)).append(" N=").append(java.util.Arrays.toString(ap)).append(" cb=").append(ss);
            b.append(" gannhat=").append(c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE));
            b.append(" iso=").append(c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE)).append(" isoGoc=").append(c.get(CameraCharacteristics.SENSOR_MAX_ANALOG_SENSITIVITY));
            b.append(" ois=").append(java.util.Arrays.toString(c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)));
            b.append(" nr=").append(java.util.Arrays.toString(c.get(CameraCharacteristics.NOISE_REDUCTION_AVAILABLE_NOISE_REDUCTION_MODES)));
            b.append(" cap=").append(java.util.Arrays.toString(c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)));
            b.append(" muc=").append(c.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) b.append(" zoom=").append(c.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE));
            android.hardware.camera2.params.StreamConfigurationMap sm = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            if (sm != null) {
                b.append(" jpg=").append(java.util.Arrays.toString(sm.getOutputSizes(android.graphics.ImageFormat.JPEG)));
                b.append(" jpgLon=").append(java.util.Arrays.toString(sm.getHighResolutionOutputSizes(android.graphics.ImageFormat.JPEG)));
                b.append(" raw=").append(java.util.Arrays.toString(sm.getOutputSizes(android.graphics.ImageFormat.RAW_SENSOR)));
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                android.hardware.camera2.params.StreamConfigurationMap mm = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP_MAXIMUM_RESOLUTION);
                if (mm != null) b.append(" jpgMax=").append(java.util.Arrays.toString(mm.getOutputSizes(android.graphics.ImageFormat.JPEG)));
            }
            o.put("more", b.toString());
        } catch (Exception ignored) {}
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
        volatile boolean hold;      // đang khoá: giữ mức sáng chung của Icam
        // bản thông số đang vẽ (web đánh số), tên bộ màu, có chỉnh màu không – đổi cùng lúc với các p… bên dưới
        int rev = 0;
        String look = "";
        boolean apply = false;
        volatile float pBase;
        volatile float pExposure, pContrast, pHighlights, pShadows, pSaturation, pTemp, pGuard, pIntensity;
        volatile float pSoft, pGlow, pGrain, pSkinK, pSkinH, pSkinHk, pSkinC = 1f, pSkinL;
        // Icam (js/icam.js): cường độ, độ nén, sửa ám màu, độ đậm, ám đích u/v, dịch tone của ô kéo – 0 cường độ = tắt
        volatile float pIcam, pIcomp = 0.3f, pIwb = 0.3f, pIvib = 1f, pIcu = 0f, pIcv = -0.006f, pIt, pImode;
        volatile float iKey = -3.2f, iHi = -0.5f;   // độ sáng chung + vùng sáng (phân vị 97%) của khung (log2 Y tuyến tính), đo ở meter()
        // lưới theo vùng của khung xem (theo hướng bộ đệm camera, cạnh dài TG ô) – chỉ vẽ khi bật Icam
        int progTg = 0, tgTex = 0, tgFb = 0, tgW, tgH;
        // ảnh nhỏ cho mịn da / toả sáng: S1 cạnh dài 480, S2 cạnh dài 120 (theo hướng bộ đệm camera) – chỉ vẽ khi đang bật
        int progCopy = 0, progDown = 0, s1Tex = 0, s2Tex = 0, s1Fb = 0, s2Fb = 0, s1W, s1H, s2W, s2H;
        int surfW, surfH;
        final float[] stm = new float[16];
        FloatBuffer quad;

        private static final String VS =
            "attribute vec2 aPos; varying vec2 vUv;\n" +
            "void main(){ vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); gl_Position = vec4(aPos, 0.0, 1.0); }";
        // Chép đúng công thức của js/gl.js (lượt 1): sRGB → P3 · giữ màu da · phơi sáng · nhiệt độ · vùng sáng/tối · tương phản ·
        // độ đậm · trộn bộ màu theo cường độ · P3 → sRGB. Sửa bên đó thì sửa cả ở đây cho khung xem khớp ảnh chụp.
        private static final float[] NO_TONE = new float[9];
        static final String FS =
            "#extension GL_OES_EGL_image_external : require\n" +
            "precision highp float;\n" +
            "varying vec2 vUv; uniform samplerExternalOES uCam; uniform sampler2D uLut;\n" +
            "uniform mat4 uST; uniform vec4 uCrop; uniform float uRot, uMirror, uN, uHasLut;\n" +
            "uniform float uExposure, uContrast, uHighlights, uShadows, uSaturation, uTemp, uSkinGuard, uIntensity;\n" +
            "uniform sampler2D uS1, uS2; uniform mat4 uSST; uniform vec2 uT1, uT2;\n" +
            "uniform float uSoft, uGlow, uGrain, uGrainCell, uSkinK, uBase; uniform vec4 uSkinT; uniform float uSharp; uniform vec2 uTx;\n" +
            "uniform sampler2D uD; uniform vec2 uTD; uniform float uDet;\n" +
            "uniform sampler2D uCN; uniform vec2 uTC; uniform float uCNR; uniform float uPS, uPR; uniform float uKv[9];\n" +
            "uniform sampler2D uTG; uniform vec2 uTGN; uniform vec4 uTK; uniform vec4 uTCo; uniform float uTM;\n" +
            "vec3 eotf(vec3 v){ v = max(v, 0.0); return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }\n" +
            "vec3 oetf(vec3 v){ v = clamp(v, 0.0, 1.0); return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }\n" +
            "vec3 srgbToP3(vec3 l){ return vec3(dot(vec3(0.822462, 0.177538, 0.0), l), dot(vec3(0.033194, 0.966806, 0.0), l), dot(vec3(0.017083, 0.072397, 0.910520), l)); }\n" +
            "vec3 p3ToSrgb(vec3 l){ return vec3(dot(vec3(1.224940, -0.224940, 0.0), l), dot(vec3(-0.042057, 1.042057, 0.0), l), dot(vec3(-0.019638, -0.078636, 1.098274), l)); }\n" +
            "float luma(vec3 c){ return dot(c, vec3(0.2290, 0.6917, 0.0793)); }\n" +
            "const mat3 P3_LMS = mat3(0.4813273, 0.2288381, 0.0839860, 0.4620679, 0.6532344, 0.2242728, 0.0564956, 0.1179544, 0.6922209);\n" +
            "const mat3 LMS_LAB = mat3(0.2104543, 1.9779985, 0.0259040, 0.7936178, -2.4285922, 0.7827718, -0.0040720, 0.4505937, -0.8086758);\n" +
            "vec3 toLab(vec3 lin){ vec3 l = P3_LMS * max(lin, 0.0); return LMS_LAB * (sign(l) * pow(abs(l), vec3(1.0 / 3.0))); }\n" +
            "const mat3 LMS_P3 = mat3(3.1281110, -1.0911285, -0.0260136, -2.2570754, 2.4132671, -0.5080277, 0.1293048, -0.3221681, 1.5333166);\n" +
            "const mat3 LAB_LMS = mat3(1.0, 1.0, 1.0, 0.3963378, -0.1055613, -0.0894842, 0.2158038, -0.0638542, -1.2914855);\n" +
            "vec3 fromLab(vec3 lab){ vec3 l = LAB_LMS * lab; return LMS_P3 * (l * l * l); }\n" +
            // hạt phim: chép y hệt GRAIN trong js/gl.js
            "float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\n" +
            "float grainN(vec2 px, float cell){ if (cell <= 1.0) return (hash12(px) + hash12(px + 17.31) - 1.0) * 2.45 * max(cell, 0.15);\n" +
            "  vec2 g = px / cell; vec2 i = floor(g); vec2 f = fract(g); f = f * f * (3.0 - 2.0 * f);\n" +
            "  float v = mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);\n" +
            "  return (v - 0.5) * 5.2; }\n" +
            // tông nền: chép y hệt BASE trong js/gl.js
            "vec3 baseTone(vec3 c, float k){ float L = luma(c); float Lb = 1.0 - pow(max(1.0 - L, 0.0), 1.0 + 0.3 * k);\n" +
            "  Lb += (Lb * Lb * (3.0 - 2.0 * Lb) - Lb) * 0.22 * k; Lb = mix(Lb, L, 0.7 * smoothstep(0.62, 0.95, L)); c *= Lb / max(L, 1e-4);\n" +
            "  float L2 = luma(c); float ch = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);\n" +
            "  return clamp(L2 + (c - L2) * (1.0 + 0.25 * k * smoothstep(0.03, 0.09, ch) * (1.0 - smoothstep(0.2, 0.6, ch)) * smoothstep(0.06, 0.25, L2)), 0.0, 1.0); }\n" +
            // phơi sáng: chép y hệt expo() trong js/gl.js (tăng sáng có vai mềm, kênh vượt 1 nhạt về trắng – không cháy, không ngả vàng)
            "vec3 expo(vec3 lin, float e){ if (e <= 0.0) return lin * exp2(e);\n" +
            "  float g = exp2(e); float Y = max(dot(lin, vec3(0.2290, 0.6917, 0.0793)), 1e-5); float t = Y * g; float k = 0.72; float Y2 = t;\n" +
            "  if (t > k) { float a = (g - k) / (1.0 - k); float x = (t - k) / (g - k); Y2 = k + (1.0 - k) * x * a / (1.0 + (a - 1.0) * x); }\n" +
            "  lin *= Y2 / Y; float m = max(max(lin.r, lin.g), lin.b);\n" +
            "  if (m > 1.0) lin = Y2 + (lin - Y2) * max((1.0 - Y2) / max(m - Y2, 1e-5), 0.0);\n" +
            "  return lin; }\n" +
            // Icam: chép y hệt toneBase / castRGB / localTone của js/gl.js (không có lớp người – máy ảnh chưa chạy AI)
            "vec4 toneBase(vec2 n, float p){ vec2 g = n * uTGN - 0.5; vec2 i0 = floor(g); vec2 f = g - i0; float ws = 0.0; vec4 acc = vec4(0.0);\n" +
            "  for (int dy = -1; dy <= 2; dy++) for (int dx = -1; dx <= 2; dx++) {\n" +
            "    vec2 ii = clamp(i0 + vec2(float(dx), float(dy)), vec2(0.0), uTGN - 1.0); vec4 t = texture2D(uTG, (ii + 0.5) / uTGN);\n" +
            "    float v = t.r * 16.0 - 14.0; vec2 d = vec2(float(dx), float(dy)) - f; float dv = p - v;\n" +
            "    float w = exp(-dot(d, d) / 1.6) * (exp(-dv * dv / 2.0) + 0.03); ws += w; acc += w * vec4(v, (t.gb - 0.5) * 0.25, t.a); }\n" +
            "  return acc / max(ws, 1e-6); }\n" +
            "vec3 castRGB(vec2 c){ return vec3(1.0 + 2.0 * c.x - c.y, 1.0 - c.x - c.y, 1.0 - c.x + 2.0 * c.y) / 3.0; }\n" +
            "vec3 localTone(vec2 n, vec3 lin){ float Y = max(luma(lin), 1e-5); float p = log2(Y); vec4 B = toneBase(n, p);\n" +
            "  if (uTCo.x > 0.0 || uTCo.y != 1.0) { vec2 cs = B.yz; float m = length(cs); if (m > 0.06) cs *= 0.06 / m;\n" +
            "    vec2 tg = uTCo.zw * mix(smoothstep(-5.5, -2.5, B.x), 1.0, uTM);\n" +
            "    vec3 g = castRGB(mix(cs, tg, uTCo.x * uTK.x)) / castRGB(cs); lin *= g / luma(g);\n" +
            "    float vib = uTCo.y + (mix(0.06, 0.12, uTM) * (1.0 - smoothstep(0.15, 0.45, B.w)) - 0.06 * uTM * smoothstep(0.5, 0.8, B.w)) * uTK.x;\n" +
            "    float L = luma(lin); lin = max(L + (lin - L) * vib, 0.0); }\n" +
            "  float e = B.x - uTK.w; float x = uTK.z < 0.0 ? clamp(-uTK.z * e * (e > 0.0 ? 1.4 * (1.0 - smoothstep(-1.3, -0.2, B.x)) * (1.0 - smoothstep(0.45, 0.85, Y)) : 1.0), -1.1, 0.35)\n" +
            "    : -uTK.z * e * (e > 0.0 ? mix(0.5, 1.0, uTM) : 1.0);\n" +
            "  if (uTK.z < 0.0) x += -uTK.z * 0.5 * clamp(p - uTK.w, -4.0, 0.0);\n" +
            "  float ks = uTK.y < 0.0 && uTM < 0.5 ? uTK.y * (1.0 - 0.9 * smoothstep(0.2, 0.6, Y)) : uTK.y;\n" +
            "  float d = clamp(ks + x, -1.2, 1.6) * uTK.x;\n" +
            "  d *= mix(0.45, 1.0, smoothstep(-11.0, -8.5, p)); lin *= exp2(d);\n" +
            "  if (d < 0.0 && uTM < 0.5) { float L = luma(lin); lin = max(L + (lin - L) * exp2(-d / 3.0), 0.0); }\n" +
            "  float Y2 = luma(lin); if ((d > 0.0 || uTM > 0.5) && Y2 > 0.9) lin *= max(0.9 + 0.1 * (1.0 - exp(-(Y2 - 0.9) / 0.1)), uTM > 0.5 ? 0.0 : min(Y, 1.0)) / Y2;\n" +
            "  return lin; }\n" +
            "vec3 s5(sampler2D t, vec2 p, vec2 o){ return texture2D(t, p).rgb * 0.4 + (texture2D(t, p + vec2(o.x, 0.0)).rgb + texture2D(t, p - vec2(o.x, 0.0)).rgb\n" +
            "  + texture2D(t, p + vec2(0.0, o.y)).rgb + texture2D(t, p - vec2(0.0, o.y)).rgb) * 0.15; }\n" +
            "vec3 lut(vec3 c){ float n = uN; float b = clamp(c.b, 0.0, 1.0) * (n - 1.0); float b0 = floor(b); float b1 = min(b0 + 1.0, n - 1.0);\n" +
            "  float x = clamp(c.r, 0.0, 1.0) * (n - 1.0) + 0.5; float y = (clamp(c.g, 0.0, 1.0) * (n - 1.0) + 0.5) / n;\n" +
            "  vec3 a = texture2D(uLut, vec2((b0 * n + x) / (n * n), y)).rgb; vec3 d = texture2D(uLut, vec2((b1 * n + x) / (n * n), y)).rgb;\n" +
            "  return mix(a, d, b - b0); }\n" +
            "void main(){ vec2 u = vUv; if (uMirror > 0.5) u.x = 1.0 - u.x; u = uCrop.xy + u * uCrop.zw; vec2 b;\n" +
            "  if (uRot < 45.0) b = u; else if (uRot < 135.0) b = vec2(u.y, 1.0 - u.x); else if (uRot < 225.0) b = 1.0 - u; else b = vec2(1.0 - u.y, u.x);\n" +
            "  vec2 t = (uST * vec4(b.x, 1.0 - b.y, 0.0, 1.0)).xy;\n" +
            "  vec3 raw = texture2D(uCam, t).rgb;\n" +
            // làm nét nhẹ chỉ ở khung xem (luồng xem trước được máy xử lý kiểu nhanh, mềm hơn ảnh chụp): chỉ độ sáng, bỏ qua dao động
            // rất nhỏ (nhiễu) và giới hạn biên độ để không viền sáng
            "  if (uSharp > 0.0) { vec2 o = uTx * 1.25; float La = (luma(texture2D(uCam, t + vec2(o.x, 0.0)).rgb) + luma(texture2D(uCam, t - vec2(o.x, 0.0)).rgb)\n" +
            "    + luma(texture2D(uCam, t + vec2(0.0, o.y)).rgb) + luma(texture2D(uCam, t - vec2(0.0, o.y)).rgb)) * 0.25; float dL = luma(raw) - La;\n" +
            "    raw = clamp(raw + clamp(dL * smoothstep(0.004, 0.016, abs(dL)), -0.06, 0.06) * uSharp, 0.0, 1.0); }\n" +
            // Icam – kết cấu (chỉ ảnh chụp, như trình sửa): cạnh biên độ lớn bớt 20% (máy làm nét gắt), dao động rất nhỏ thêm 20%
            "  if (uDet > 0.0) { float Lb = luma(s5(uD, (uSST * vec4(b.x, 1.0 - b.y, 0.0, 1.0)).xy, uTD)); float dd = luma(raw) - Lb; float ad = abs(dd);\n" +
            "    raw = clamp(raw + dd * (0.2 * (1.0 - smoothstep(0.003, 0.015, ad)) - 0.2 * smoothstep(0.015, 0.06, ad)) * uDet, 0.0, 1.0); }\n" +
            "  vec2 sp = (uSST * vec4(b.x, 1.0 - b.y, 0.0, 1.0)).xy;\n" +
            // khử nhiễu ảnh chụp (chỉ ảnh tĩnh, uCNR = độ mạnh theo ISO). Màu: lấy từ bản 1/4 đã lọc nếu màu hai bên gần nhau (không loang
            // qua mép màu). Độ sáng: chỉ trung bình với 8 điểm kề có chênh lệch cỡ nhiễu – vân gạch, vải, chữ giữ nguyên.
            "  if (uCNR > 0.0) { vec2 o = uTC * 1.5; float Lr = luma(raw); float sg = 0.004 + 0.014 * uCNR; float sw = 1.0; float sl = Lr;\n" +
            "    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { if (i == 0 && j == 0) continue;\n" +
            "      float l = luma(texture2D(uCam, t + vec2(float(i), float(j)) * uTx).rgb); float q = (l - Lr) / sg; float k = exp(-q * q); sl += l * k; sw += k; }\n" +
            "    float Ln = mix(Lr, sl / sw, min(1.0, uCNR * 1.5));\n" +
            "    vec3 bl = texture2D(uCN, sp).rgb * 0.4 + (texture2D(uCN, sp + vec2(o.x, 0.0)).rgb + texture2D(uCN, sp - vec2(o.x, 0.0)).rgb\n" +
            "      + texture2D(uCN, sp + vec2(0.0, o.y)).rgb + texture2D(uCN, sp - vec2(0.0, o.y)).rgb) * 0.15;\n" +
            "    vec3 cr = raw - Lr; vec3 cb = bl - luma(bl); float cd = length(cr - cb) / (0.03 + 0.05 * uCNR);\n" +
            "    raw = clamp(Ln + mix(cr, cb, min(1.0, uCNR * 2.0) * exp(-cd * cd)), 0.0, 1.0); }\n" +
            // làm nét ảnh chụp (uPS độ mạnh, uPR bán kính theo điểm ảnh ≈ cỡ chi tiết thấy được khi xem vừa màn hình): 8 điểm quanh, chỉ độ sáng,
            // bỏ dao động cỡ nhiễu (ngưỡng tăng theo ISO), giới hạn biên độ để không viền sáng
            "  if (uPS > 0.0) { vec2 o = uTx * uPR; vec2 g = o * 0.7071; float La = (luma(texture2D(uCam, t + vec2(o.x, 0.0)).rgb) + luma(texture2D(uCam, t - vec2(o.x, 0.0)).rgb)\n" +
            "    + luma(texture2D(uCam, t + vec2(0.0, o.y)).rgb) + luma(texture2D(uCam, t - vec2(0.0, o.y)).rgb) + luma(texture2D(uCam, t + g).rgb) + luma(texture2D(uCam, t - g).rgb)\n" +
            "    + luma(texture2D(uCam, t + vec2(g.x, -g.y)).rgb) + luma(texture2D(uCam, t + vec2(-g.x, g.y)).rgb)) * 0.125; float dL = luma(raw) - La; float th = 0.003 + 0.007 * uCNR;\n" +
            "    raw = clamp(raw + clamp(dL * smoothstep(th, th * 3.0, abs(dL)) * uPS, -0.09, 0.07), 0.0, 1.0); }\n" +
            "  vec3 c = oetf(srgbToP3(eotf(raw)));\n" +
            "  if (uBase > 0.0) c = baseTone(c, uBase);\n" +
            "  if (uTK.x > 0.0) c = oetf(clamp(localTone(sp, eotf(c)), 0.0, 1.0));\n" +
            // mịn da: đoán da theo màu, bớt chi tiết biên độ nhỏ (so với ảnh nhỏ S1/S2), giữ cạnh lớn
            "  if (uSoft > 0.0) {\n" +
            "    vec3 lab0 = toLab(eotf(c)); float C0 = length(lab0.yz); float d0 = mod(atan(lab0.z, lab0.y) - 0.873 + 3.14159265, 6.2831853) - 3.14159265;\n" +
            "    float sk = uSoft * exp(-((d0 / 0.42) * (d0 / 0.42))) * smoothstep(0.015, 0.035, C0) * (1.0 - smoothstep(0.13, 0.19, C0)) * smoothstep(0.18, 0.32, lab0.x) * (1.0 - smoothstep(0.94, 0.99, lab0.x));\n" +
            "    if (sk > 0.002) { float L = luma(raw); float d1 = L - luma(s5(uS1, sp, uT1 * 1.5)); float d2 = L - luma(s5(uS2, sp, uT2));\n" +
            "      float Ln = L - sk * (0.9 * d1 * exp(-(d1 * d1) / (0.045 * 0.045)) + 0.55 * d2 * exp(-(d2 * d2) / (0.06 * 0.06)));\n" +
            "      c = clamp(c * (clamp(Ln, 0.0, 1.0) / max(L, 1e-4)), 0.0, 1.0); } }\n" +
            "  float guard = 0.0;\n" +
            "  if (uSkinGuard > 0.0 && (uTemp != 0.0 || uSaturation != 0.0)) {\n" +
            "    vec3 lab0 = toLab(eotf(c)); float C0 = length(lab0.yz), h0 = atan(lab0.z, lab0.y);\n" +
            "    float d0 = mod(h0 - 0.873 + 3.14159265, 6.2831853) - 3.14159265;\n" +
            "    guard = uSkinGuard * exp(-((d0 / 0.40) * (d0 / 0.40))) * smoothstep(0.015, 0.035, C0) * (1.0 - smoothstep(0.12, 0.18, C0))\n" +
            "          * smoothstep(0.25, 0.40, lab0.x) * (1.0 - smoothstep(0.92, 0.98, lab0.x)); }\n" +
            "  float tempK = uTemp * (1.0 - guard), satK = uSaturation * (1.0 - guard);\n" +
            "  vec3 lin = expo(eotf(c), uExposure);\n" +
            "  vec3 wb = vec3(1.0 + 0.10 * tempK, 1.0, 1.0 - 0.10 * tempK); lin *= wb / luma(wb);\n" +
            "  c = oetf(lin); float L = luma(c); float Ln = L;\n" +
            "  Ln += uHighlights * 0.28 * smoothstep(0.45, 1.0, L) * (uHighlights > 0.0 ? (1.0 - L) * 2.0 : L);\n" +
            "  Ln += uShadows * 0.28 * (1.0 - smoothstep(0.0, 0.55, L)) * (uShadows > 0.0 ? 1.0 : L * 2.0);\n" +
            "  Ln = (Ln - 0.5) * (1.0 + uContrast) + 0.5;\n" +
            "  c *= clamp(Ln, 0.0, 1.2) / max(L, 1e-4);\n" +
            "  float L2 = luma(c); c = clamp(L2 + (c - L2) * (1.0 + satK), 0.0, 1.0);\n" +
            "  if (uHasLut > 0.5 && uIntensity > 0.0) c = mix(c, lut(c), uIntensity);\n" +
            // tông da (như js/gl.js, không AI: đoán da theo màu)
            "  if (uSkinK > 0.0) { vec3 lab = toLab(eotf(c)); float C = length(lab.yz); float h = atan(lab.z, lab.y);\n" +
            "    float d = mod(h - 0.873 + 3.14159265, 6.2831853) - 3.14159265;\n" +
            "    float w = exp(-((d / 0.32) * (d / 0.32))) * smoothstep(0.012, 0.03, C) * smoothstep(0.22, 0.38, lab.x) * (1.0 - smoothstep(0.93, 0.99, lab.x)) * (1.0 - smoothstep(0.10, 0.16, C)) * uSkinK;\n" +
            "    if (w > 0.001) { float dt = mod(uSkinT.x - h + 3.14159265, 6.2831853) - 3.14159265; float h2 = h + dt * uSkinT.y * w;\n" +
            "      float C2 = C * (1.0 + (uSkinT.z - 1.0) * w); float Lk = lab.x + uSkinT.w * w * (1.0 - lab.x);\n" +
            "      c = oetf(clamp(fromLab(vec3(Lk, C2 * cos(h2), C2 * sin(h2))), 0.0, 1.0)); } }\n" +
            // toả sáng: phần sáng loang ra (2 bán kính, từ ảnh nhỏ), tương phản dịu – như lượt 2 của js/gl.js
            "  if (uGlow > 0.0) { vec3 lin = eotf(c); float ev = exp2(uExposure);\n" +
            "    vec3 b1 = srgbToP3(eotf(s5(uS1, sp, uT1 * 2.5))) * ev; vec3 b2 = srgbToP3(eotf(s5(uS2, sp, uT2 * 2.5))) * ev;\n" +
            "    vec3 hl = b1 * smoothstep(0.35, 0.95, luma(b1)) * 0.45 + b2 * smoothstep(0.3, 0.9, luma(b2)) * 0.55;\n" +
            "    lin = mix(lin, lin * 0.9 + b2 * 0.1, uGlow * 0.6) + hl * uGlow * 0.55;\n" +
            "    lin = lin * (1.0 + 0.35 * uGlow) / (1.0 + 0.35 * uGlow * lin); c = oetf(clamp(lin, 0.0, 1.0)); }\n" +
            "  if (uGrain > 0.0) { float L = luma(c); c = clamp(c + grainN(gl_FragCoord.xy, uGrainCell) * uGrain * 0.06 * (0.3 + 2.8 * L * (1.0 - L)), 0.0, 1.0); }\n" +
            // ảnh chụp: đường sáng tối khớp với khung xem lúc bấm (9 nấc, 0 = giữ nguyên)
            "  { float L = luma(c); float a = 0.0; for (int i = 0; i < 9; i++) a += uKv[i] * max(0.0, 1.0 - abs(L * 8.0 - float(i))); c = clamp(c * max(1.0 + a / max(L, 0.02), 0.0), 0.0, 1.0); }\n" +
            "  gl_FragColor = vec4(oetf(p3ToSrgb(eotf(c))), 1.0); }";

        /** Lượt thu nhỏ: chép khung camera (theo hướng bộ đệm) vào S1 – 4 mẫu để đỡ răng cưa. */
        static final String VS_FB = "attribute vec2 aPos; varying vec2 vUv;\n" + "void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }";
        static final String FS_COPY =
            "#extension GL_OES_EGL_image_external : require\n" +
            "precision mediump float; varying vec2 vUv; uniform samplerExternalOES uCam; uniform mat4 uST; uniform vec2 uO;\n" +
            "void main(){ vec2 t = (uST * vec4(vUv, 0.0, 1.0)).xy;\n" +
            "  gl_FragColor = vec4((texture2D(uCam, t + uO).rgb + texture2D(uCam, t - uO).rgb + texture2D(uCam, t + vec2(uO.x, -uO.y)).rgb + texture2D(uCam, t - vec2(uO.x, -uO.y)).rgb) * 0.25, 1.0); }";
        /** Icam: lưới theo vùng (như toneGrid của js/icam.js) – mỗi ô lấy 6×6 điểm của khung camera, phủ rộng 1,5 ô cho mượt. */
        static final String FS_TG =
            "#extension GL_OES_EGL_image_external : require\n" +
            "precision highp float; varying vec2 vUv; uniform samplerExternalOES uCam; uniform mat4 uST; uniform vec2 uCell;\n" +
            "vec3 eotf(vec3 v){ v = max(v, 0.0); return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }\n" +
            "void main(){ float L = 0.0, S = 0.0, wn = 0.0; vec2 uv = vec2(0.0);\n" +
            "  for (int j = 0; j < 6; j++) for (int i = 0; i < 6; i++) {\n" +
            "    vec2 q = clamp(vUv + ((vec2(float(i), float(j)) + 0.5) / 6.0 - 0.5) * uCell * 1.5, 0.0, 1.0);\n" +
            "    vec3 c = eotf(texture2D(uCam, (uST * vec4(q, 0.0, 1.0)).xy).rgb);\n" +
            "    float Y = dot(c, vec3(0.2290, 0.6917, 0.0793)); L += log2(max(Y, 1.0 / 16384.0));\n" +
            "    float sm = c.r + c.g + c.b; float mx = max(max(c.r, c.g), c.b); float mn = min(min(c.r, c.g), c.b);\n" +
            "    if (sm > 1e-4) { vec2 a = vec2(c.r - c.g, c.b - c.g) / sm;\n" +
            "      float w = exp(-dot(a, a) / 0.0032) * smoothstep(0.02, 0.08, Y) * (1.0 - smoothstep(0.9, 0.99, mx));\n" +
            "      uv += w * a; wn += w; if (Y > 0.01) S += (mx - mn) / mx; } }\n" +
            "  L /= 36.0; S /= 36.0; float conf = min(1.0, wn / 9.0); uv = wn > 1e-6 ? uv / wn * conf : vec2(0.0);\n" +
            "  gl_FragColor = vec4(clamp((L + 14.0) / 16.0, 0.0, 1.0), clamp(0.5 + uv * 4.0, 0.0, 1.0), clamp(S, 0.0, 1.0)); }";
        static final String FS_DOWN =
            "precision mediump float; varying vec2 vUv; uniform sampler2D uSrc; uniform vec2 uO;\n" +
            "void main(){ gl_FragColor = vec4((texture2D(uSrc, vUv + uO).rgb + texture2D(uSrc, vUv - uO).rgb + texture2D(uSrc, vUv + vec2(uO.x, -uO.y)).rgb + texture2D(uSrc, vUv - vec2(uO.x, -uO.y)).rgb) * 0.25, 1.0); }";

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
            progCopy = 0;   // ngữ cảnh GL mới: tạo lại ảnh nhỏ khi cần
            progTg = 0;
            prog = program(VS, FS);
            quad = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            quad.put(new float[] { -1, -1, 1, -1, -1, 1, 1, 1 }).position(0);
            if (lutBytes != null) uploadLut(lutBytes, StlCameraPlugin.this.lutN);   // ngữ cảnh GL dựng lại: bảng màu cũ đã mất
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
            boolean small = pSoft > 0f || pGlow > 0f;
            if (small) smallPass();   // chỉ khi bật mịn da / toả sáng
            boolean icam = pIcam > 0f;
            if (icam) tonePass();
            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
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
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uExposure"), pExposure);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSharp"), 0.6f);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uTx"), 1f / Math.max(1, bufW), 1f / Math.max(1, bufH));
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uContrast"), pContrast);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uHighlights"), pHighlights);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uShadows"), pShadows);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSaturation"), pSaturation);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uTemp"), pTemp);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSkinGuard"), pGuard);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uIntensity"), pIntensity);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE2);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, small ? s1Tex : 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uS1"), 2);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE3);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, small ? s2Tex : 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uS2"), 3);
            GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uSST"), 1, false, IDENT, 0);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uT1"), 1f / Math.max(1, s1W), 1f / Math.max(1, s1H));
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uT2"), 1f / Math.max(1, s2W), 1f / Math.max(1, s2H));
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSoft"), small ? pSoft : 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uGlow"), small ? pGlow : 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uGrain"), pGrain);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uGrainCell"), Math.max(0.5f, Math.min(rw, rh) / 1100f));
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSkinK"), pSkinK);
            GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uSkinT"), pSkinH, pSkinHk, pSkinC, pSkinL);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uBase"), pBase);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uCN"), 2);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uCNR"), 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uPS"), 0f);
            GLES20.glUniform1fv(GLES20.glGetUniformLocation(prog, "uKv"), 9, NO_TONE, 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uD"), 6);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uDet"), 0f);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE5);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, icam ? tgTex : 0);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTG"), 5);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uTGN"), Math.max(1, tgW), Math.max(1, tgH));
            float key = iKey;
            GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uTK"), icam ? pIcam : 0f, keyShift(key, pIt, pImode, iHi), icomp(pIcomp, key, iHi, pIt, pImode), key);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uTM"), pImode);
            GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uTCo"), pIwb, pIvib, pIcu, pIcv);
            int aPos = GLES20.glGetAttribLocation(prog, "aPos");
            GLES20.glEnableVertexAttribArray(aPos);
            GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, quad);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        }

        final float[] IDENT = { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 };

        /** Vẽ khung camera thu nhỏ vào S1 (cạnh dài 480) rồi S2 (cạnh dài 120) – theo hướng bộ đệm, phủ kín bộ đệm. */
        private void smallPass() {
            int L = Math.max(bufW, bufH);
            int w1 = Math.max(4, Math.round(bufW * 480f / L)), h1 = Math.max(4, Math.round(bufH * 480f / L));
            int w2 = Math.max(2, Math.round(w1 / 4f)), h2 = Math.max(2, Math.round(h1 / 4f));
            if (progCopy == 0) {
                progCopy = program(VS_FB, FS_COPY);
                progDown = program(VS_FB, FS_DOWN);
                int[] t = new int[2], f = new int[2];
                GLES20.glGenTextures(2, t, 0);
                GLES20.glGenFramebuffers(2, f, 0);
                s1Tex = t[0]; s2Tex = t[1]; s1Fb = f[0]; s2Fb = f[1];
                s1W = s1H = s2W = s2H = 0;
            }
            if (w1 != s1W || h1 != s1H) {
                s1W = w1; s1H = h1; s2W = w2; s2H = h2;
                int[][] dims = { { w1, h1 }, { w2, h2 } };
                int[] tx = { s1Tex, s2Tex }, fb = { s1Fb, s2Fb };
                for (int i = 0; i < 2; i++) {
                    texParams(tx[i]);
                    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, dims[i][0], dims[i][1], 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
                    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fb[i]);
                    GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, tx[i], 0);
                }
            }
            // S1 ← camera
            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, s1Fb);
            GLES20.glViewport(0, 0, s1W, s1H);
            GLES20.glUseProgram(progCopy);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(progCopy, "uCam"), 0);
            GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(progCopy, "uST"), 1, false, stm, 0);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(progCopy, "uO"), 1f / Math.max(1, bufW), 1f / Math.max(1, bufH));
            drawQuad(progCopy);
            // S2 ← S1
            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, s2Fb);
            GLES20.glViewport(0, 0, s2W, s2H);
            GLES20.glUseProgram(progDown);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, s1Tex);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(progDown, "uSrc"), 0);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(progDown, "uO"), 1f / s1W, 1f / s1H);
            drawQuad(progDown);
        }

        /** Icam: lưới theo vùng của khung camera (cạnh dài 32 ô, theo hướng bộ đệm như S1). */
        private void tonePass() {
            int L = Math.max(bufW, bufH);
            int w = Math.max(2, Math.round(bufW * 32f / L)), h = Math.max(2, Math.round(bufH * 32f / L));
            if (progTg == 0) {
                progTg = program(VS_FB, FS_TG);
                int[] t = new int[1], f = new int[1];
                GLES20.glGenTextures(1, t, 0);
                GLES20.glGenFramebuffers(1, f, 0);
                tgTex = t[0]; tgFb = f[0]; tgW = tgH = 0;
            }
            if (w != tgW || h != tgH) {
                tgW = w; tgH = h;
                nearest(tgTex);
                GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, tgFb);
                GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, tgTex, 0);
            }
            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, tgFb);
            GLES20.glViewport(0, 0, tgW, tgH);
            GLES20.glUseProgram(progTg);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(progTg, "uCam"), 0);
            GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(progTg, "uST"), 1, false, stm, 0);
            GLES20.glUniform2f(GLES20.glGetUniformLocation(progTg, "uCell"), 1f / tgW, 1f / tgH);
            drawQuad(progTg);
        }

        private void drawQuad(int p) {
            int a = GLES20.glGetAttribLocation(p, "aPos");
            GLES20.glEnableVertexAttribArray(a);
            GLES20.glVertexAttribPointer(a, 2, GLES20.GL_FLOAT, false, 0, quad);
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
