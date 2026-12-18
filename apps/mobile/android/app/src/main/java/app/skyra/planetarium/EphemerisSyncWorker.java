package app.skyra.planetarium;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

public class EphemerisSyncWorker extends Worker {
  public static final String PREFS_NAME = "SkyraEphemerisCache";
  private static final String WORK_NAME = "skyra_ephemeris_periodic_sync";
  private static final String TLE_URL =
      "https://raw.githubusercontent.com/FTS18/skyra/ephemeris-data/tle_live.json";
  private static final String COMETS_URL =
      "https://raw.githubusercontent.com/FTS18/skyra/ephemeris-data/comets_live.json";

  public EphemerisSyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
    super(context, params);
  }

  public static void schedulePeriodic(Context context) {
    Constraints constraints = new Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build();

    PeriodicWorkRequest periodic = new PeriodicWorkRequest.Builder(
        EphemerisSyncWorker.class,
        24,
        TimeUnit.HOURS
    )
        .setConstraints(constraints)
        .build();

    WorkManager manager = WorkManager.getInstance(context);
    manager.enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, periodic);

    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    if (!prefs.contains("tle") || !prefs.contains("comets")) {
      manager.enqueue(new OneTimeWorkRequest.Builder(EphemerisSyncWorker.class)
          .setConstraints(constraints)
          .build());
    }
  }

  @NonNull
  @Override
  public Result doWork() {
    SharedPreferences prefs =
        getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    SharedPreferences.Editor editor = prefs.edit();
    boolean updatedAny = false;

    String tleJson = fetchString(TLE_URL);
    if (tleJson != null && tleJson.contains("\"records\"")) {
      editor.putString("tle", tleJson);
      updatedAny = true;
    }

    String cometsJson = fetchString(COMETS_URL);
    if (cometsJson != null && cometsJson.contains("\"seeds\"")) {
      editor.putString("comets", cometsJson);
      updatedAny = true;
    }

    if (updatedAny) {
      editor.apply();
    }
    return Result.success();
  }

  private String fetchString(String targetUrl) {
    HttpURLConnection conn = null;
    try {
      URL url = new URL(targetUrl);
      conn = (HttpURLConnection) url.openConnection();
      conn.setConnectTimeout(6000);
      conn.setReadTimeout(8000);
      conn.setUseCaches(false);
      conn.setRequestProperty("Accept", "application/json");
      if (conn.getResponseCode() != HttpURLConnection.HTTP_OK) return null;

      StringBuilder sb = new StringBuilder();
      try (BufferedReader reader = new BufferedReader(
          new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
        String line;
        while ((line = reader.readLine()) != null) {
          sb.append(line);
        }
      }
      return sb.toString();
    } catch (Exception ignored) {
      return null;
    } finally {
      if (conn != null) conn.disconnect();
    }
  }
}
