package __PACKAGE__;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CatchCountAlarmPlugin.class); // before super.onCreate, as Capacitor requires for plugins of the app itself
        super.onCreate(savedInstanceState);
    }
}
