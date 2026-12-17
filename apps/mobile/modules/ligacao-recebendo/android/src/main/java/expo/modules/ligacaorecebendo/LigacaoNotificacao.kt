package expo.modules.ligacaorecebendo

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person

object LigacaoNotificacao {
  const val CANAL = "ligacao"
  const val EXTRA_ACAO = "ligacao_acao"
  const val EXTRA_CALL_ID = "ligacao_callId"
  private const val TIMEOUT_MS = 45_000L

  fun idDe(callId: String): Int = 7000 + (callId.hashCode() and 0x0FFFFFFF) % 100000

  private fun criarCanal(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (nm.getNotificationChannel(CANAL) != null) return
    val canal = NotificationChannel(CANAL, "Ligações recebidas", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Toca e abre em tela cheia quando alguém liga"
      setSound(
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 800, 600, 800, 600)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setBypassDnd(true)
    }
    nm.createNotificationChannel(canal)
  }

  private fun intentDoApp(context: Context, acao: String, callId: String): Intent? {
    val base = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    return Intent(base).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
      putExtra(EXTRA_ACAO, acao)
      putExtra(EXTRA_CALL_ID, callId)
    }
  }

  private fun flagsPi() = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

  fun mostrar(context: Context, callId: String, titulo: String, texto: String) {
    criarCanal(context)
    val id = idDe(callId)

    val abrir = intentDoApp(context, "abrir", callId)
    val atender = intentDoApp(context, "atender", callId)
    val piAbrir = abrir?.let { PendingIntent.getActivity(context, id * 3, it, flagsPi()) }
    val piAtender = atender?.let { PendingIntent.getActivity(context, id * 3 + 1, it, flagsPi()) }
    val recusar = Intent(context, RecusarReceiver::class.java).apply {
      putExtra(EXTRA_CALL_ID, callId)
    }
    val piRecusar = PendingIntent.getBroadcast(context, id * 3 + 2, recusar, flagsPi())

    val iconeRes = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
      .takeIf { it != 0 } ?: context.applicationInfo.icon

    val b = NotificationCompat.Builder(context, CANAL)
      .setSmallIcon(iconeRes)
      .setContentTitle(titulo)
      .setContentText(texto)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(false)
      .setTimeoutAfter(TIMEOUT_MS)
      .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), android.media.AudioManager.STREAM_RING)
      .setVibrate(longArrayOf(0, 800, 600, 800, 600))
    if (piAbrir != null) b.setContentIntent(piAbrir)
    if (piAtender != null) {
      b.setFullScreenIntent(piAtender, true)
      b.addAction(0, "Atender", piAtender)
    }
    b.addAction(0, "Recusar", piRecusar)

    val notificacao = b.build()
    notificacao.flags = notificacao.flags or Notification.FLAG_INSISTENT
    try {
      NotificationManagerCompat.from(context).notify(id, notificacao)
    } catch (_: SecurityException) {
      // Sem permissão de avisos (Android 13+): nada a fazer.
    }
  }

  fun cancelar(context: Context, callId: String) {
    NotificationManagerCompat.from(context).cancel(idDe(callId))
  }
}
