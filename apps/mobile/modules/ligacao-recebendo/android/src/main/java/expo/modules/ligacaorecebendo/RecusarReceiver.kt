package expo.modules.ligacaorecebendo

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Botão "Recusar": some com a notificação e guarda a recusa para o app avisar o servidor quando abrir. */
class RecusarReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val callId = intent.getStringExtra(LigacaoNotificacao.EXTRA_CALL_ID) ?: return
    LigacaoNotificacao.cancelar(context, callId)
    LigacaoStore.guardar(context, "recusar", callId)
  }
}
