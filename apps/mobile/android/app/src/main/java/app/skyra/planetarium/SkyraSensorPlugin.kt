package app.skyra.planetarium

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "SkyraSensor")
class SkyraSensorPlugin : Plugin(), SensorEventListener {
  private var sensorManager: SensorManager? = null
  private var rotationSensor: Sensor? = null
  private val quat = FloatArray(4)

  override fun load() {
    val manager = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    sensorManager = manager
    rotationSensor = manager?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
  }

  @PluginMethod
  fun startSensors(call: PluginCall) {
    val manager = sensorManager
    val sensor = rotationSensor
    if (manager == null || sensor == null) {
      call.reject("Rotation vector sensor unavailable")
      return
    }
    manager.unregisterListener(this)
    manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME)
    call.resolve()
  }

  @PluginMethod
  fun stopSensors(call: PluginCall) {
    sensorManager?.unregisterListener(this)
    call.resolve()
  }

  override fun onSensorChanged(event: SensorEvent) {
    if (event.sensor.type != Sensor.TYPE_ROTATION_VECTOR) return
    SensorManager.getQuaternionFromVector(quat, event.values)
    val payload = JSObject().apply {
      put("w", quat[0].toDouble())
      put("x", quat[1].toDouble())
      put("y", quat[2].toDouble())
      put("z", quat[3].toDouble())
      put("accuracyDeg", if (event.accuracy >= SensorManager.SENSOR_STATUS_ACCURACY_HIGH) 3.0 else 12.0)
      put("timestampMs", System.currentTimeMillis())
    }
    notifyListeners("orientation", payload)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
    // Reported alongside each orientation sample.
  }

  override fun handleOnDestroy() {
    sensorManager?.unregisterListener(this)
    super.handleOnDestroy()
  }
}

