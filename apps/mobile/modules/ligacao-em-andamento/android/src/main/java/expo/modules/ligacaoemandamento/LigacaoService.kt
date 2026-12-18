package expo.modules.ligacaoemandamento

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Serviço em primeiro plano da ligação: sem ele, o Android corta o microfone (e a câmera) pouco
 * depois de o app ir para o segundo plano. Mostra a notificação fixa com o tempo da ligação, que
 * abre o app ao tocar, e o botão de desligar.
 */
class LigacaoService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACAO_DESLIGAR) {
      LigacaoEmAndamentoModule.avisarDesligar()
      encerrar()
      return START_NOT_STICKY
    }

    val nome = intent?.getStringExtra(EXTRA_NOME) ?: "Ligação"
    val estado = intent?.getStringExtra(EXTRA_ESTADO) ?: ""
    val desde = intent?.getLongExtra(EXTRA_DESDE, 0L) ?: 0L
    val video = intent?.getBooleanExtra(EXTRA_VIDEO, false) ?: false

    criarCanal()
    val notificacao = montar(nome, estado, desde, video)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(ID, notificacao, tipos(video))
      } else {
        startForeground(ID, notificacao)
      }
    } catch (_: Exception) {
      // Ex.: Android 14 recusando um tipo sem a permissão em uso. Tenta só com a notificação.
      try {
        startForeground(ID, notificacao)
      } catch (_: Exception) {
        stopSelf()
      }
    }
    // Se o sistema matar o serviço, não volta sozinho: a ligação já terá acabado.
    return START_NOT_STICKY
  }

  /** Arrastou o app para fora da lista de recentes: encerra a ligação, como fechar o app. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    LigacaoEmAndamentoModule.avisarDesligar()
    encerrar()
    super.onTaskRemoved(rootIntent)
  }

  private fun encerrar() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    stopSelf()
  }

  private fun permitido(permissao: String) =
    ContextCompat.checkSelfPermission(this, permissao) == PackageManager.PERMISSION_GRANTED

  /** Só pede os tipos cuja permissão está liberada: o Android 14 recusa o serviço do contrário. */
  private fun tipos(video: Boolean): Int {
    var tipos = 0
    if (permitido(Manifest.permission.RECORD_AUDIO)) tipos = tipos or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
    if (video && permitido(Manifest.permission.CAMERA)) tipos = tipos or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
    return if (tipos == 0) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else tipos
  }

  private fun criarCanal() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val gerente = getSystemService(NotificationManager::class.java) ?: return
    if (gerente.getNotificationChannel(CANAL) != null) return
    val canal = NotificationChannel(CANAL, "Ligação em andamento", NotificationManager.IMPORTANCE_LOW).apply {
      description = "Mostra a ligação enquanto o app está em segundo plano"
      setShowBadge(false)
      setSound(null, null)
      enableVibration(false)
    }
    gerente.createNotificationChannel(canal)
  }

  private fun montar(nome: String, estado: String, desde: Long, video: Boolean): android.app.Notification {
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    // Tocar na notificação traz o app de volta, na tela da ligação.
    val abrir = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
    }
    val tocar = abrir?.let { PendingIntent.getActivity(this, 0, it, flags) }

    val desligar = PendingIntent.getService(
      this,
      1,
      Intent(this, LigacaoService::class.java).setAction(ACAO_DESLIGAR),
      flags,
    )

    val texto = estado.ifBlank { if (video) "Chamada de vídeo em andamento" else "Ligação em andamento" }

    return NotificationCompat.Builder(this, CANAL)
      .setSmallIcon(icone())
      .setColor(0xFFCE3736.toInt())
      .setContentTitle(nome)
      .setContentText(texto)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setContentIntent(tocar)
      .addAction(0, "Desligar", desligar)
      .apply {
        // Com a ligação atendida, o próprio Android conta o tempo na notificação.
        if (desde > 0) {
          setWhen(desde)
          setShowWhen(true)
          setUsesChronometer(true)
        } else {
          setShowWhen(false)
        }
      }
      .build()
  }

  /** O ícone branco das notificações do app; sem ele, o ícone do app. */
  private fun icone(): Int {
    val proprio = resources.getIdentifier("notification_icon", "drawable", packageName)
    return if (proprio != 0) proprio else applicationInfo.icon
  }

  companion object {
    const val ACAO_INICIAR = "expo.modules.ligacaoemandamento.INICIAR"
    const val ACAO_DESLIGAR = "expo.modules.ligacaoemandamento.DESLIGAR"
    const val EXTRA_NOME = "nome"
    const val EXTRA_ESTADO = "estado"
    const val EXTRA_DESDE = "desde"
    const val EXTRA_VIDEO = "video"
    private const val CANAL = "ligacao-em-andamento"
    private const val ID = 4207
  }
}
