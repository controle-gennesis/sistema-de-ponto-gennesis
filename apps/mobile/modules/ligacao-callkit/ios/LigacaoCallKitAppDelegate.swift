import ExpoModulesCore
import UIKit

/// Registra o PushKit já na abertura do app: necessário para o VoIP push chegar com o app fechado.
public class LigacaoCallKitAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    GerenteCallKit.shared.registrarVoip()
    return true
  }
}
