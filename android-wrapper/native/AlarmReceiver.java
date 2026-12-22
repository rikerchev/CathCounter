// CatchCount: started by the system at the moment of the alarm (see AlarmCore.schedule). It works without the page and without Capacitor.
package __PACKAGE__;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !AlarmCore.ACTION.equals(intent.getAction())) return;
        final PendingResult pending = goAsync(); // the receiver stays alive until the sound has ended
        AlarmCore.ring(
            context,
            intent.getIntExtra("id", 0),
            intent.getStringExtra("title"),
            intent.getStringExtra("body"),
            new Runnable() {
                @Override
                public void run() {
                    pending.finish();
                }
            }
        );
    }
}
