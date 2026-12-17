import ExpoModulesCore
import CallKit
import AVFoundation

/// Reporta a ligação ao CallKit SÓ para o iOS mostrar que há ligação ativa (pílula verde
/// "Toque para voltar à ligação" e Dynamic Island). O áudio continua sendo do react-native-webrtc:
/// este módulo não mexe na AVAudioSession; apenas avisa o JS quando o sistema ativa/desativa o áudio.
public class LigacaoCallKitModule: Module {
  private var provider: CXProvider?
  private let controller = CXCallController()
  private var delegado: Delegado?
  private var chamada: UUID?

  public func definition() -> ModuleDefinition {
    Name("LigacaoCallKit")
    Events("aoDesligar", "aoAtivarAudio", "aoDesativarAudio")

    // estado: "chamando" | "conectando" | "emCurso"
    Function("iniciar") { (nome: String, estado: String, video: Bool) in
      self.iniciar(nome: nome, estado: estado, video: video)
    }
    Function("parar") {
      self.parar()
    }
    OnDestroy {
      self.parar()
    }
  }

  private func garantirProvider() -> CXProvider {
    if let p = provider { return p }
    let config = CXProviderConfiguration()
    config.supportsVideo = true
    config.maximumCallGroups = 1
    config.maximumCallsPerCallGroup = 1
    config.supportedHandleTypes = [.generic]
    config.includesCallsInRecents = false
    let d = Delegado(modulo: self)
    let p = CXProvider(configuration: config)
    p.setDelegate(d, queue: nil)
    delegado = d
    provider = p
    return p
  }

  private func iniciar(nome: String, estado: String, video: Bool) {
    let p = garantirProvider()
    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: nome)
    update.localizedCallerName = nome
    update.hasVideo = video
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false

    if let id = chamada {
      p.reportCall(with: id, updated: update)
      if estado == "emCurso" { p.reportOutgoingCall(with: id, connectedAt: nil) }
      return
    }

    let id = UUID()
    chamada = id
    let handle = CXHandle(type: .generic, value: nome)
    let acao = CXStartCallAction(call: id, handle: handle)
    acao.isVideo = video
    acao.contactIdentifier = nome
    controller.request(CXTransaction(action: acao)) { [weak self] erro in
      guard let self = self, self.chamada == id else { return }
      if erro != nil {
        // Sem CallKit a ligação segue normal, só sem o indicador do sistema.
        self.chamada = nil
        return
      }
      p.reportCall(with: id, updated: update)
      if estado == "emCurso" {
        p.reportOutgoingCall(with: id, connectedAt: nil)
      } else {
        p.reportOutgoingCall(with: id, startedConnectingAt: nil)
      }
    }
  }

  private func parar() {
    guard let id = chamada else { return }
    chamada = nil
    provider?.reportCall(with: id, endedAt: nil, reason: .remoteEnded)
  }

  fileprivate func desligarPeloSistema(_ id: UUID) {
    guard chamada == id else { return }
    chamada = nil
    sendEvent("aoDesligar")
  }

  fileprivate func audio(ativou: Bool) {
    sendEvent(ativou ? "aoAtivarAudio" : "aoDesativarAudio")
  }

  private class Delegado: NSObject, CXProviderDelegate {
    weak var modulo: LigacaoCallKitModule?
    init(modulo: LigacaoCallKitModule) { self.modulo = modulo }

    func providerDidReset(_ provider: CXProvider) {
      modulo?.chamada = nil
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
      action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
      modulo?.desligarPeloSistema(action.callUUID)
      action.fulfill()
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
      modulo?.audio(ativou: true)
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
      modulo?.audio(ativou: false)
    }
  }
}
