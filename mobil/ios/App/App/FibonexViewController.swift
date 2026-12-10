import UIKit
import Capacitor

/// Capacitor'ın ana ekranı; uygulamaya özel yerel eklentileri kaydeder.
/// Main.storyboard bu sınıfı kullanır.
class FibonexViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AbonelikPlugin())
    }
}
