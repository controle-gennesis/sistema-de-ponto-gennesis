package expo.modules.ligacaoemandamento

import android.content.Intent
import android.os.Bundle
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Liga e desliga o serviço da ligação em andamento. O botão "Desligar" da notificação volta para o
 * JS pelo evento "aoDesligar".
 */
class LigacaoEmAndamentoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LigacaoEmAndamento")

    Events("aoDesligar")

    OnCreate { instancia = this@LigacaoEmAndamentoModule }

    OnDestroy {
      if (instancia === this@LigacaoEmAndamentoModule) instancia = null
    }

    /** Começa (ou atualiza) a notificação. `desde` em milissegundos; 0 enquanto ainda chama. */
    Function("iniciar") { nome: String, estado: String, desde: Double, video: Boolean ->
      val contexto = appContext.reactContext
      if (contexto != null) {
        val intent = Intent(contexto, LigacaoService::class.java).apply {
          action = LigacaoService.ACAO_INICIAR
          putExtra(LigacaoService.EXTRA_NOME, nome)
          putExtra(LigacaoService.EXTRA_ESTADO, estado)
          putExtra(LigacaoService.EXTRA_DESDE, desde.toLong())
          putExtra(LigacaoService.EXTRA_VIDEO, video)
        }
        try {
          ContextCompat.startForegroundService(contexto, intent)
        } catch (_: Exception) {
          // Sem permissão de iniciar agora (app já em segundo plano): a ligação segue sem a notificação.
        }
      }
      // Sem `return@Function` solto (o compilador recusa): o bloco sempre termina em Unit.
      Unit
    }

    Function("parar") {
      val contexto = appContext.reactContext
      if (contexto != null) {
        contexto.stopService(Intent(contexto, LigacaoService::class.java))
      }
      Unit
    }
  }

  companion object {
    @Volatile
    private var instancia: LigacaoEmAndamentoModule? = null

    fun avisarDesligar() {
      instancia?.sendEvent("aoDesligar", Bundle())
    }
  }
}
