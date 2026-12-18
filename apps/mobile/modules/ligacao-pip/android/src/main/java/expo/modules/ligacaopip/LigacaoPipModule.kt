package expo.modules.ligacaopip

import android.app.Activity
import android.app.PictureInPictureParams
import android.os.Build
import android.os.Bundle
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Imagem sobre imagem (PiP) da chamada de vídeo. O JS liga com `definirPipAtivo(true)` só enquanto há
 * vídeo em curso; ao apertar Início a MainActivity vira a janelinha flutuante e o JS recebe
 * "aoMudarPip" ao entrar e ao sair dela.
 */
class LigacaoPipModule : Module() {
  @Volatile
  private var ativo = false
  private var activityOuvida: ComponentActivity? = null
  private var ouvinte: Consumer<PictureInPictureModeChangedInfo>? = null

  private fun parametros(): PictureInPictureParams? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
    val b = PictureInPictureParams.Builder().setAspectRatio(Rational(9, 16))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) b.setAutoEnterEnabled(ativo)
    return b.build()
  }

  private fun atualizarParametros(activity: Activity?) {
    val p = parametros() ?: return
    try {
      activity?.setPictureInPictureParams(p)
    } catch (_: Exception) {
      // Aparelho sem suporte a PiP: a chamada segue normalmente.
    }
  }

  private fun ouvirModo(activity: Activity?) {
    if (activity !is ComponentActivity || activity === activityOuvida) return
    desouvirModo()
    val c = Consumer<PictureInPictureModeChangedInfo> { info ->
      sendEvent("aoMudarPip", Bundle().apply { putBoolean("emPip", info.isInPictureInPictureMode) })
    }
    activity.addOnPictureInPictureModeChangedListener(c)
    activityOuvida = activity
    ouvinte = c
  }

  private fun desouvirModo() {
    val a = activityOuvida
    val c = ouvinte
    if (a != null && c != null) a.removeOnPictureInPictureModeChangedListener(c)
    activityOuvida = null
    ouvinte = null
  }

  override fun definition() = ModuleDefinition {
    Name("LigacaoPip")

    Events("aoMudarPip")

    OnActivityEntersForeground { ouvirModo(appContext.currentActivity) }

    OnDestroy { desouvirModo() }

    /** Liga/desliga a entrada automática no PiP (só deve ficar ligado com vídeo em curso). */
    Function("definirPipAtivo") { valor: Boolean ->
      ativo = valor
      val activity = appContext.currentActivity
      ouvirModo(activity)
      atualizarParametros(activity)
      Unit
    }

    Function("estaEmPip") {
      val a = appContext.currentActivity
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && a?.isInPictureInPictureMode == true
    }

    // Android 8 a 11: entra no PiP quando o usuário aperta Início. No 12+ a entrada é automática (acima).
    OnUserLeavesActivity {
      if (ativo && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        val p = parametros()
        if (p != null) {
          try {
            appContext.currentActivity?.enterPictureInPictureMode(p)
          } catch (_: Exception) {
            // Sem PiP neste aparelho/configuração.
          }
        }
      }
    }
  }
}
