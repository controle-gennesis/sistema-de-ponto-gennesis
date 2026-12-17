import ExpoModulesCore
import CallKit
import AVFoundation

/// Ligações no CallKit. O CXProvider é único e fica em `GerenteCallKit.shared`.
/// - Ligação em andamento: só mostra o indicador do sistema (pílula verde / Dynamic Island).
///   O áudio continua sendo do react-native-webrtc; o módulo apenas avisa o JS quando o sistema ativa/desativa o áudio.
/// - Ligação recebida: chega por VoIP push (PushKit) e aparece na tela nativa; atender/recusar viram eventos.
public class LigacaoCallKitModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LigacaoCallKit")
    Events("aoDesligar", "aoAtivarAudio", "aoDesativarAudio", "aoTokenVoip", "aoAcaoDeChamada")

    OnCreate {
      GerenteCallKit.shared.modulo = self
    }

    // estado: "chamando" | "conectando" | "emCurso"
    Function("iniciar") { (nome: String, estado: String, video: Bool) in
      GerenteCallKit.shared.iniciar(nome: nome, estado: estado, video: video)
    }
    Function("parar") {
      GerenteCallKit.shared.parar()
    }
    Function("registrarVoip") { () -> String? in
      return GerenteCallKit.shared.registrarVoip()
    }
    Function("tomarAcaoPendente") { () -> [String: String]? in
      return GerenteCallKit.shared.tomarAcaoPendente()
    }
    Function("terminarRecebendo") { (callId: String) in
      GerenteCallKit.shared.terminarRecebendo(callId: callId)
    }
    OnDestroy {
      GerenteCallKit.shared.parar()
      if GerenteCallKit.shared.modulo === self {
        GerenteCallKit.shared.modulo = nil
      }
    }
  }
}
