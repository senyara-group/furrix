package fr.furrix.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FurrixDevicePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
