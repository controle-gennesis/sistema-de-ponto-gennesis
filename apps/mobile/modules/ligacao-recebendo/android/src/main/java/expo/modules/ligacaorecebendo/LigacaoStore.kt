package expo.modules.ligacaorecebendo

import android.content.Context
import org.json.JSONObject

/** Ação pendente (atender / abrir / recusar) guardada para o app ler quando abrir. */
object LigacaoStore {
  private const val PREFS = "ligacao_recebendo"
  private const val VALIDADE_ABRIR_MS = 60_000L
  private const val VALIDADE_RECUSAR_MS = 5 * 60_000L

  fun guardar(context: Context, tipo: String, callId: String) {
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString("acao", JSONObject().put("tipo", tipo).put("callId", callId).put("ts", System.currentTimeMillis()).toString())
      .apply()
  }

  /** Devolve e limpa. Nulo se não há ou se ficou velha demais. */
  fun tomar(context: Context): Map<String, String>? {
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val bruto = prefs.getString("acao", null) ?: return null
    prefs.edit().remove("acao").apply()
    return try {
      val o = JSONObject(bruto)
      val tipo = o.getString("tipo")
      val idade = System.currentTimeMillis() - o.optLong("ts", 0L)
      val validade = if (tipo == "recusar") VALIDADE_RECUSAR_MS else VALIDADE_ABRIR_MS
      if (idade > validade) null else mapOf("tipo" to tipo, "callId" to o.optString("callId", ""))
    } catch (_: Exception) {
      null
    }
  }
}
