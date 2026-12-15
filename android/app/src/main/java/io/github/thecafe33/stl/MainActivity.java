package io.github.thecafe33.stl;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(StlNativePlugin.class);
        registerPlugin(StlCameraPlugin.class);
        registerPlugin(StlVideoPlugin.class);
        registerPlugin(StlAiPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Nút Quay lại: hỏi phần web trước (window.stlBack – vd. đang ở máy ảnh thì đóng bảng / ngăn kéo / về màn chỉnh);
        // web không xử lý thì mới thoát app như mặc định
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = bridge != null ? bridge.getWebView() : null;
                if (wv == null) {
                    exit();
                    return;
                }
                wv.evaluateJavascript("(function(){try{return !!(window.stlBack&&window.stlBack());}catch(e){return false;}})()", (v) -> {
                    if (!"true".equals(v)) exit();
                });
            }

            private void exit() {
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
