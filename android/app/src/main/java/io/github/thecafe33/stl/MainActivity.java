package io.github.thecafe33.stl;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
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
    }
}
