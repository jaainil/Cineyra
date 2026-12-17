package expo.modules.cineyrainstallreferrer

import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import android.os.Handler
import android.os.Looper
import java.util.concurrent.atomic.AtomicBoolean

class CineyraInstallReferrerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CineyraInstallReferrer")

    AsyncFunction("readReferrer") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("ERR_CONTEXT", "Android context unavailable", null)
        return@AsyncFunction
      }
      val client = InstallReferrerClient.newBuilder(context).build()
      val settled = AtomicBoolean(false)
      val handler = Handler(Looper.getMainLooper())
      fun finish(value: String?, retry: Boolean = false) {
        if (!settled.compareAndSet(false, true)) return
        handler.removeCallbacksAndMessages(null)
        try { client.endConnection() } catch (_: Exception) {}
        if (retry) promise.reject("ERR_REFERRER", "Install referrer temporarily unavailable", null)
        else promise.resolve(value)
      }
      handler.postDelayed({ finish(null, true) }, 5000)
      try {
        client.startConnection(object : InstallReferrerStateListener {
          override fun onInstallReferrerSetupFinished(responseCode: Int) {
            when (responseCode) {
              InstallReferrerClient.InstallReferrerResponse.OK -> {
                try {
                  val details = client.installReferrer
                  val age = System.currentTimeMillis() / 1000 - details.installBeginTimestampSeconds
                  // Avoid reopening stale links on upgrades / existing installations.
                  finish(if (age in 0L..604800L) details.installReferrer else null)
                } catch (_: Exception) { finish(null, true) }
              }
              InstallReferrerClient.InstallReferrerResponse.FEATURE_NOT_SUPPORTED -> finish(null)
              else -> finish(null, true)
            }
          }
          override fun onInstallReferrerServiceDisconnected() { finish(null, true) }
        })
      } catch (_: Exception) { finish(null, true) }
    }
  }
}
