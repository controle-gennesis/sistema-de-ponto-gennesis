import CoreImage
import Foundation
import ImageIO
import QuartzCore
import ReplayKit

/// Manda a tela para o app pelo formato que o react-native-webrtc espera: cada quadro é uma
/// "resposta HTTP" com o JPEG no corpo e o tamanho e a orientação no cabeçalho.
class SampleHandler: RPBroadcastSampleHandler {
  private let grupo = "group.br.com.gennesis.conecta"
  /// Nome fixo do soquete que o app abre.
  private let arquivo = "rtc_SSFD"

  private let fila = DispatchQueue(label: "br.com.gennesis.conecta.tela")
  private let contexto = CIContext(options: nil)
  private let ocupado = DispatchSemaphore(value: 1)
  private var soquete: Int32 = -1
  private var leitura: DispatchSourceRead?
  private var ultimoQuadro: CFTimeInterval = 0

  override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
    if !conectar() {
      encerrar("Abra a ligação no Conecta e toque em Compartilhar a tela.")
    }
  }

  override func broadcastFinished() {
    fechar()
  }

  override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
    guard sampleBufferType == .video, soquete >= 0 else { return }
    // Até 15 quadros por segundo, e sem enfileirar: a extensão tem pouca memória.
    let agora = CACurrentMediaTime()
    guard agora - ultimoQuadro >= 1.0 / 15.0, ocupado.wait(timeout: .now()) == .success else { return }
    ultimoQuadro = agora

    guard let mensagem = autoreleasepool(invoking: { montar(sampleBuffer) }) else {
      ocupado.signal()
      return
    }
    fila.async { [weak self] in
      guard let self = self else { return }
      self.escrever(mensagem)
      self.ocupado.signal()
    }
  }

  private func montar(_ sampleBuffer: CMSampleBuffer) -> Data? {
    guard let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return nil }
    let largura = CVPixelBufferGetWidth(pixels)
    let altura = CVPixelBufferGetHeight(pixels)
    // Lado maior em até 1280: dá para ler o texto sem estourar a memória nem a rede.
    let escala = min(1.0, 1280.0 / CGFloat(max(largura, altura)))
    let imagem = CIImage(cvPixelBuffer: pixels).transformed(by: CGAffineTransform(scaleX: escala, y: escala))
    let l = Int(imagem.extent.width)
    let a = Int(imagem.extent.height)
    let chave = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
    guard
      let cores = CGColorSpace(name: CGColorSpace.sRGB),
      let jpeg = contexto.jpegRepresentation(of: imagem, colorSpace: cores, options: [chave: 0.6])
    else { return nil }

    let orientacao = (CMGetAttachment(sampleBuffer, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil) as? NSNumber)?.intValue ?? 1
    let resposta = CFHTTPMessageCreateResponse(nil, 200, nil, kCFHTTPVersion1_1).takeRetainedValue()
    CFHTTPMessageSetHeaderFieldValue(resposta, "Content-Length" as CFString, "\(jpeg.count)" as CFString)
    CFHTTPMessageSetHeaderFieldValue(resposta, "Buffer-Width" as CFString, "\(l)" as CFString)
    CFHTTPMessageSetHeaderFieldValue(resposta, "Buffer-Height" as CFString, "\(a)" as CFString)
    CFHTTPMessageSetHeaderFieldValue(resposta, "Buffer-Orientation" as CFString, "\(orientacao)" as CFString)
    CFHTTPMessageSetBody(resposta, jpeg as CFData)
    return CFHTTPMessageCopySerializedMessage(resposta)?.takeRetainedValue() as Data?
  }

  private func conectar() -> Bool {
    guard let pasta = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: grupo) else { return false }
    let caminho = pasta.appendingPathComponent(arquivo).path

    var endereco = sockaddr_un()
    endereco.sun_family = sa_family_t(AF_UNIX)
    let limite = MemoryLayout.size(ofValue: endereco.sun_path)
    guard caminho.utf8.count < limite else { return false }
    _ = withUnsafeMutablePointer(to: &endereco.sun_path) { destino in
      destino.withMemoryRebound(to: CChar.self, capacity: limite) { strncpy($0, caminho, limite - 1) }
    }

    let novo = socket(AF_UNIX, SOCK_STREAM, 0)
    guard novo >= 0 else { return false }
    // Sem isto, escrever depois que o app fechou derrubaria a extensão.
    var sim: Int32 = 1
    setsockopt(novo, SOL_SOCKET, SO_NOSIGPIPE, &sim, socklen_t(MemoryLayout<Int32>.size))
    let resultado = withUnsafePointer(to: &endereco) { ponteiro in
      ponteiro.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        connect(novo, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
      }
    }
    guard resultado == 0 else {
      close(novo)
      return false
    }
    soquete = novo

    // O app nunca escreve: se der para ler e vier vazio, a ligação acabou ou ele parou de compartilhar.
    let fonte = DispatchSource.makeReadSource(fileDescriptor: novo, queue: fila)
    fonte.setEventHandler { [weak self] in
      var lixo = [UInt8](repeating: 0, count: 64)
      let tamanho = lixo.count
      if read(novo, &lixo, tamanho) <= 0 { self?.encerrar("Compartilhamento encerrado.") }
    }
    // Fecha só depois que a fonte parar de olhar o soquete.
    fonte.setCancelHandler { close(novo) }
    leitura = fonte
    fonte.resume()
    return true
  }

  private func escrever(_ dados: Data) {
    guard soquete >= 0 else { return }
    let completo = dados.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) -> Bool in
      guard let inicio = bytes.baseAddress else { return true }
      var enviado = 0
      while enviado < bytes.count {
        let n = write(soquete, inicio + enviado, bytes.count - enviado)
        if n <= 0 { return false }
        enviado += n
      }
      return true
    }
    if !completo { encerrar("Compartilhamento encerrado.") }
  }

  private func fechar() {
    soquete = -1
    leitura?.cancel()
    leitura = nil
  }

  private func encerrar(_ motivo: String) {
    fechar()
    finishBroadcastWithError(
      NSError(domain: RPRecordingErrorDomain, code: 1, userInfo: [NSLocalizedFailureReasonErrorKey: motivo])
    )
  }
}
