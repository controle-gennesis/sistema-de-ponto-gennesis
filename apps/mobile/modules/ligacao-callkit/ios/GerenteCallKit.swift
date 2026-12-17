import Foundation
import CallKit
import PushKit
import AVFoundation

/// Dono do ÚNICO CXProvider do app e do registro PushKit. Usado pelo módulo JS e pelo AppDelegateSubscriber.
final class GerenteCallKit: NSObject, CXProviderDelegate, PKPushRegistryDelegate {
  static let shared = GerenteCallKit()

  private let trava = NSRecursiveLock()
  private var _provider: CXProvider?
  let controller = CXCallController()
  private var registro: PKPushRegistry?
  private var tokenVoip: String?

  /// Ligação em andamento (atendida/saindo) conhecida pelo módulo.
  var chamada: UUID?
  private var recebendo: [String: UUID] = [:]
  private var callIdPorUUID: [UUID: String] = [:]
  private var atendidas = Set<UUID>()
  private var pendente: (tipo: String, callId: String, quando: Date)?

  weak var modulo: LigacaoCallKitModule?

  private func sync<T>(_ bloco: () -> T) -> T {
    trava.lock()
    defer { trava.unlock() }
    return bloco()
  }

  // MARK: Provider

  var provider: CXProvider {
    sync {
      if let p = _provider { return p }
      let config = CXProviderConfiguration()
      config.supportsVideo = true
      config.maximumCallGroups = 1
      config.maximumCallsPerCallGroup = 1
      config.supportedHandleTypes = [.generic]
      config.includesCallsInRecents = false
      let p = CXProvider(configuration: config)
      p.setDelegate(self, queue: .main)
      _provider = p
      return p
    }
  }

  // MARK: PushKit

  /// Cria o registro PushKit (idempotente) e devolve o token em cache.
  @discardableResult
  func registrarVoip() -> String? {
    sync {
      if registro == nil {
        let r = PKPushRegistry(queue: .main)
        r.delegate = self
        r.desiredPushTypes = [.voIP]
        registro = r
      }
      return tokenVoip
    }
  }

  func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
    guard type == .voIP else { return }
    let token = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
    sync { tokenVoip = token }
    modulo?.sendEvent("aoTokenVoip", ["token": token])
  }

  func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    guard type == .voIP else { return }
    sync { tokenVoip = nil }
  }

  func pushRegistry(
    _ registry: PKPushRegistry,
    didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    guard type == .voIP else { completion(); return }
    let dados = payload.dictionaryPayload
    let callId = Self.texto(dados["callId"])
    let nome = Self.texto(dados["nome"]) ?? "Ligação"
    let video = Self.booleano(dados["video"])

    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: nome)
    update.localizedCallerName = nome
    update.hasVideo = video
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false

    guard let callId = callId, !callId.isEmpty else {
      // Payload inválido: a Apple exige reportar uma chamada; reporta e encerra em seguida.
      let id = UUID()
      provider.reportNewIncomingCall(with: id, update: update) { [weak self] _ in
        self?.provider.reportCall(with: id, endedAt: nil, reason: .failed)
        completion()
      }
      return
    }

    let (id, duplicada): (UUID, Bool) = sync {
      if let existente = recebendo[callId] { return (existente, true) }
      let novo = UUID(uuidString: callId) ?? UUID()
      recebendo[callId] = novo
      callIdPorUUID[novo] = callId
      return (novo, false)
    }

    // Duplicada: reporta o mesmo UUID (o sistema recusa com erro, sem tela nova) só para cumprir a regra da Apple.
    provider.reportNewIncomingCall(with: id, update: update) { [weak self] erro in
      if erro != nil && !duplicada {
        self?.sync {
          self?.recebendo[callId] = nil
          self?.callIdPorUUID[id] = nil
        }
      }
      completion()
    }
  }

  private static func texto(_ valor: Any?) -> String? {
    if let s = valor as? String { return s }
    if let n = valor as? NSNumber { return n.stringValue }
    return nil
  }

  private static func booleano(_ valor: Any?) -> Bool {
    if let b = valor as? Bool { return b }
    if let n = valor as? NSNumber { return n.boolValue }
    if let s = valor as? String { return s == "true" || s == "1" }
    return false
  }

  // MARK: Ações pedidas pelo JS

  func iniciar(nome: String, estado: String, video: Bool) {
    let p = provider
    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: nome)
    update.localizedCallerName = nome
    update.hasVideo = video
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false

    let existente: (UUID, Bool)? = sync {
      if let id = chamada { return (id, atendidas.contains(id)) }
      return nil
    }
    if let (id, recebida) = existente {
      p.reportCall(with: id, updated: update)
      // Chamada recebida e atendida já está conectada: só atualiza.
      if estado == "emCurso" && !recebida { p.reportOutgoingCall(with: id, connectedAt: nil) }
      return
    }

    let id = UUID()
    sync { chamada = id }
    let handle = CXHandle(type: .generic, value: nome)
    let acao = CXStartCallAction(call: id, handle: handle)
    acao.isVideo = video
    acao.contactIdentifier = nome
    controller.request(CXTransaction(action: acao)) { [weak self] erro in
      guard let self = self else { return }
      let continua = self.sync { self.chamada == id }
      guard continua else { return }
      if erro != nil {
        // Sem CallKit a ligação segue normal, só sem o indicador do sistema.
        self.sync { self.chamada = nil }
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

  func parar() {
    let id: UUID? = sync {
      guard let id = chamada else { return nil }
      chamada = nil
      atendidas.remove(id)
      if let cid = callIdPorUUID[id] {
        recebendo[cid] = nil
        callIdPorUUID[id] = nil
      }
      return id
    }
    guard let id = id else { return }
    _provider?.reportCall(with: id, endedAt: nil, reason: .remoteEnded)
  }

  func tomarAcaoPendente() -> [String: String]? {
    sync {
      guard let a = pendente else { return nil }
      pendente = nil
      // Ação antiga demais (app aberto muito depois) já não vale.
      if Date().timeIntervalSince(a.quando) > 60 { return nil }
      return ["tipo": a.tipo, "callId": a.callId]
    }
  }

  /// Encerra a chamada recebida (usuário atendeu/recusou pela tela do app), sem eventos.
  func terminarRecebendo(callId: String) {
    let id: UUID? = sync {
      if let p = pendente, p.callId == callId { pendente = nil }
      guard let id = recebendo[callId] else { return nil }
      recebendo[callId] = nil
      callIdPorUUID[id] = nil
      // Já atendida pelo CallKit: ela virou a chamada em andamento; não derruba.
      if atendidas.contains(id) { return nil }
      return id
    }
    guard let id = id else { return }
    _provider?.reportCall(with: id, endedAt: nil, reason: .answeredElsewhere)
  }

  // MARK: CXProviderDelegate

  func providerDidReset(_ provider: CXProvider) {
    sync {
      chamada = nil
      recebendo.removeAll()
      callIdPorUUID.removeAll()
      atendidas.removeAll()
    }
  }

  func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    let callId: String? = sync {
      let id = action.callUUID
      guard let cid = callIdPorUUID[id] else { return nil }
      atendidas.insert(id)
      chamada = id
      pendente = (tipo: "atender", callId: cid, quando: Date())
      return cid
    }
    action.fulfill()
    if let cid = callId {
      modulo?.sendEvent("aoAcaoDeChamada", ["tipo": "atender", "callId": cid])
    }
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    let id = action.callUUID
    enum Resultado { case recusou(String), desligou, nada }
    let r: Resultado = sync {
      if atendidas.contains(id) {
        atendidas.remove(id)
        if let cid = callIdPorUUID[id] { recebendo[cid] = nil; callIdPorUUID[id] = nil }
        if chamada == id { chamada = nil; return .desligou }
        return .nada
      }
      if let cid = callIdPorUUID[id] {
        recebendo[cid] = nil
        callIdPorUUID[id] = nil
        pendente = (tipo: "recusar", callId: cid, quando: Date())
        return .recusou(cid)
      }
      if chamada == id { chamada = nil; return .desligou }
      return .nada
    }
    switch r {
    case .recusou(let cid):
      modulo?.sendEvent("aoAcaoDeChamada", ["tipo": "recusar", "callId": cid])
    case .desligou:
      modulo?.sendEvent("aoDesligar")
    case .nada:
      break
    }
    action.fulfill()
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    modulo?.sendEvent("aoAtivarAudio")
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    modulo?.sendEvent("aoDesativarAudio")
  }
}
