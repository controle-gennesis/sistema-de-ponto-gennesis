package expo.modules.ligacaorecebendo

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.content.Context
import android.content.ContextWrapper
import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject

/**
 * Intercepta o push de ligação (data.type == "call"). Com o app aberto não mostra nada (a ligação chega
 * pelo WebSocket); com o app em segundo plano ou fechado mostra a notificação em tela cheia.
 * Qualquer outra mensagem segue para o expo-notifications.
 */
class LigacaoFirebaseService : FirebaseMessagingService() {
  /** Serviço do expo-notifications, criado por reflexão (não dá para depender dele em tempo de compilação). */
  private val expo: FirebaseMessagingService? by lazy {
    try {
      val servico = Class.forName("expo.modules.notifications.service.ExpoFirebaseMessagingService")
        .getDeclaredConstructor()
        .newInstance() as FirebaseMessagingService
      ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java).apply {
        isAccessible = true
      }.invoke(servico, this)
      servico
    } catch (e: Throwable) {
      Log.w("LigacaoFirebase", "Não consegui repassar ao expo-notifications", e)
      null
    }
  }

  override fun onNewToken(token: String) {
    expo?.onNewToken(token)
  }

  override fun onDeletedMessages() {
    expo?.onDeletedMessages()
  }

  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val dados = try {
      // O Expo manda o `data` do servidor como JSON dentro da chave "body".
      remoteMessage.data["body"]?.let { JSONObject(it) }
    } catch (_: Exception) {
      null
    }
    if (dados == null || dados.optString("type") != "call") {
      expo?.onMessageReceived(remoteMessage)
      return
    }
    if (emPrimeiroPlano()) return

    val callId = dados.optString("callId", dados.optString("chatId", "ligacao"))
    val grupo = dados.optString("grupo", "")
    val autor = dados.optString("autor", "")
    val titulo = when {
      grupo.isNotBlank() -> grupo
      autor.isNotBlank() -> autor
      else -> remoteMessage.data["title"] ?: remoteMessage.notification?.title ?: "Ligação"
    }
    val texto = if (dados.has("video")) {
      if (dados.optBoolean("video", false)) "Chamada de vídeo" else "Ligação de voz"
    } else {
      remoteMessage.data["message"] ?: remoteMessage.notification?.body ?: "Ligação de voz"
    }
    LigacaoNotificacao.mostrar(applicationContext, callId, titulo, texto)
  }

  private fun emPrimeiroPlano(): Boolean {
    return try {
      val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val eu = am.runningAppProcesses?.firstOrNull { it.pid == android.os.Process.myPid() }
      eu?.importance == RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    } catch (_: Exception) {
      false
    }
  }
}
