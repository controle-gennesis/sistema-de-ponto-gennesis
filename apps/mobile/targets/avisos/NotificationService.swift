import Intents
import UserNotifications

/// Aviso de mensagem ou ligação do chat apresentado como "Communication Notification": foto da pessoa ou do grupo
/// no lugar do ícone do app. Qualquer falha entrega o aviso como ele chegou.
class NotificationService: UNNotificationServiceExtension {
  private var entregar: ((UNNotificationContent) -> Void)?
  private var original: UNNotificationContent?

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    entregar = contentHandler
    original = request.content

    // O Expo manda o `data` do aviso dentro de "body" (ver backend/src/lib/chatPush.ts).
    guard
      let dados = request.content.userInfo["body"] as? [String: Any],
      // Mensagem, ligação chegando e ligação perdida.
      let tipo = dados["type"] as? String,
      ["chat", "call", "call-missed"].contains(tipo),
      let chatId = dados["chatId"] as? String,
      let autorId = dados["de"] as? String,
      let autor = dados["autor"] as? String
    else {
      concluir(request.content)
      return
    }

    Task {
      async let fotoDoAutor = imagem(dados["avatar"] as? String)
      async let fotoDoGrupo = imagem(dados["fotoGrupo"] as? String)
      let conteudo = comoMensagem(
        request.content,
        chatId: chatId,
        autorId: autorId,
        autor: autor,
        fotoDoAutor: await fotoDoAutor,
        grupo: dados["grupo"] as? String,
        fotoDoGrupo: await fotoDoGrupo
      )
      concluir(conteudo)
    }
  }

  override func serviceExtensionTimeWillExpire() {
    if let original { concluir(original) }
  }

  private func concluir(_ conteudo: UNNotificationContent) {
    DispatchQueue.main.async {
      self.entregar?(conteudo)
      self.entregar = nil
    }
  }

  private func imagem(_ endereco: String?) async -> INImage? {
    guard let endereco, let url = URL(string: endereco) else { return nil }
    let pedido = URLRequest(url: url, timeoutInterval: 10)
    guard
      let (bytes, resposta) = try? await URLSession.shared.data(for: pedido),
      (resposta as? HTTPURLResponse)?.statusCode == 200
    else { return nil }
    return INImage(imageData: bytes)
  }

  private func comoMensagem(
    _ conteudo: UNNotificationContent,
    chatId: String,
    autorId: String,
    autor: String,
    fotoDoAutor: INImage?,
    grupo: String?,
    fotoDoGrupo: INImage?
  ) -> UNNotificationContent {
    let remetente = INPerson(
      personHandle: INPersonHandle(value: autorId, type: .unknown),
      nameComponents: nil,
      displayName: autor,
      image: fotoDoAutor,
      contactIdentifier: nil,
      customIdentifier: autorId
    )
    let eu = INPerson(
      personHandle: INPersonHandle(value: "eu", type: .unknown),
      nameComponents: nil,
      displayName: nil,
      image: nil,
      contactIdentifier: nil,
      customIdentifier: "eu",
      isMe: true
    )
    // Com dois destinatários o iPhone trata como conversa em grupo e mostra o nome do grupo.
    let intencao = INSendMessageIntent(
      recipients: grupo == nil ? [eu] : [eu, remetente],
      outgoingMessageType: .outgoingMessageText,
      content: conteudo.body,
      speakableGroupName: grupo.map { INSpeakableString(spokenPhrase: $0) },
      conversationIdentifier: chatId,
      serviceName: nil,
      sender: remetente,
      attachments: nil
    )
    if grupo != nil, let fotoDoGrupo {
      intencao.setImage(fotoDoGrupo, forParameterNamed: \.speakableGroupName)
    }

    let interacao = INInteraction(intent: intencao, response: nil)
    interacao.direction = .incoming
    interacao.donate(completion: nil)

    // O nome de quem mandou já vem da intenção; o subtítulo repetiria.
    let base = (conteudo.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
    base.subtitle = ""
    return (try? base.updating(from: intencao)) ?? conteudo
  }
}
