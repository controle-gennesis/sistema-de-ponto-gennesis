package expo.modules.ligacaorecebendo

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LigacaoRecebendoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LigacaoRecebendo")

    Events("aoAcaoDeChamada")

    OnCreate { instancia = this@LigacaoRecebendoModule }

    OnDestroy {
      if (instancia === this@LigacaoRecebendoModule) instancia = null
    }

    /** Devolve e limpa a ação pendente (atender / abrir / recusar). */
    Function("tomarAcaoPendente") {
      val contexto = appContext.reactContext
      if (contexto == null) null else LigacaoStore.tomar(contexto)
    }

    Function("cancelar") { callId: String ->
      val contexto = appContext.reactContext
      if (contexto != null) LigacaoNotificacao.cancelar(contexto, callId)
      Unit
    }

    Function("podeTelaCheia") {
      val contexto = appContext.reactContext
      if (contexto == null || Build.VERSION.SDK_INT < 34) {
        true
      } else {
        (contexto.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).canUseFullScreenIntent()
      }
    }

    Function("abrirAjusteTelaCheia") {
      val contexto = appContext.reactContext
      if (contexto != null) {
        val pacote = Uri.parse("package:${contexto.packageName}")
        val intent = if (Build.VERSION.SDK_INT >= 34) {
          Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pacote)
        } else {
          Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pacote)
        }.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
          contexto.startActivity(intent)
        } catch (_: Exception) {
          try {
            contexto.startActivity(
              Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pacote).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
          } catch (_: Exception) {
            // Sem tela de ajustes: nada a fazer.
          }
        }
      }
      Unit
    }
  }

  companion object {
    @Volatile
    private var instancia: LigacaoRecebendoModule? = null

    fun avisar(tipo: String, callId: String) {
      val b = Bundle().apply {
        putString("tipo", tipo)
        putString("callId", callId)
      }
      try {
        instancia?.sendEvent("aoAcaoDeChamada", b)
      } catch (_: Exception) {
        // Módulo ainda sem ponte; o app lê pela ação pendente.
      }
    }
  }
}
