package expo.modules.ligacaorecebendo

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference

/** Package (achado pelo autolinking pelo nome) que liga o listener de ciclo de vida da MainActivity. */
class LigacaoRecebendoPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(LigacaoLifecycleListener())
}

class LigacaoLifecycleListener : ReactActivityLifecycleListener {
  private var atividade: WeakReference<Activity>? = null

  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    atividade = WeakReference(activity)
    tratar(activity, activity.intent)
  }

  override fun onResume(activity: Activity) {
    atividade = WeakReference(activity)
  }

  override fun onNewIntent(intent: Intent): Boolean {
    val activity = atividade?.get() ?: return false
    tratar(activity, intent)
    return false
  }

  private fun tratar(activity: Activity, intent: Intent?) {
    val acao = intent?.getStringExtra(LigacaoNotificacao.EXTRA_ACAO) ?: return
    val callId = intent.getStringExtra(LigacaoNotificacao.EXTRA_CALL_ID) ?: ""
    // Evita tratar de novo se a Activity for recriada com o mesmo Intent.
    intent.removeExtra(LigacaoNotificacao.EXTRA_ACAO)
    intent.removeExtra(LigacaoNotificacao.EXTRA_CALL_ID)

    try {
      if (Build.VERSION.SDK_INT >= 27) {
        activity.setShowWhenLocked(true)
        activity.setTurnScreenOn(true)
        (activity.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager)
          ?.requestDismissKeyguard(activity, null)
      }
    } catch (_: Exception) {
      // Segue sem acender a tela.
    }

    if (acao == "atender") LigacaoNotificacao.cancelar(activity, callId)
    LigacaoStore.guardar(activity, acao, callId)
    LigacaoRecebendoModule.avisar(acao, callId)
  }
}
