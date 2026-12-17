import Capacitor
import CoreMotion

@objc(SkyraSensorPlugin)
public class SkyraSensorPlugin: CAPPlugin, CAPBridgedPlugin {
  public let identifier = "SkyraSensorPlugin"
  public let jsName = "SkyraSensor"
  public let pluginMethods: [CAPPluginMethod] = [
    CAPPluginMethod(name: "startSensors", returnType: CAPPluginReturnPromise),
    CAPPluginMethod(name: "stopSensors", returnType: CAPPluginReturnPromise)
  ]

  private let motionManager = CMMotionManager()
  private let queue = OperationQueue()

  @objc func startSensors(_ call: CAPPluginCall) {
    guard motionManager.isDeviceMotionAvailable else {
      call.reject("CoreMotion device motion unavailable")
      return
    }
    let rateHz = max(15.0, min(120.0, call.getDouble("rateHz") ?? 100.0))
    motionManager.deviceMotionUpdateInterval = 1.0 / rateHz
    motionManager.startDeviceMotionUpdates(
      using: .xTrueNorthZVertical,
      to: queue
    ) { [weak self] motion, _ in
      guard let self = self, let q = motion?.attitude.quaternion else { return }
      self.notifyListeners("orientation", data: [
        "x": q.x,
        "y": q.y,
        "z": q.z,
        "w": q.w,
        "accuracyDeg": 3.0,
        "timestampMs": Int(Date().timeIntervalSince1970 * 1000)
      ])
    }
    call.resolve()
  }

  @objc func stopSensors(_ call: CAPPluginCall) {
    motionManager.stopDeviceMotionUpdates()
    call.resolve()
  }

  deinit {
    motionManager.stopDeviceMotionUpdates()
  }
}
