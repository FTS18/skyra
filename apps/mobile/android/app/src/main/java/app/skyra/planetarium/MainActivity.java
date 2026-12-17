package app.skyra.planetarium;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(SkyraSensorPlugin.class);
    super.onCreate(savedInstanceState);
  }
}
