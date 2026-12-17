package expo.modules.cineyrainstallreferrer

import android.os.Handler
import android.os.Looper
import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean

class CineyraInstallReferrerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CineyraInstallReferrer")
    AsyncFunction("getReferrer") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("E_CONTEXT", "Android context unavailable", null)
        return@AsyncFunction
      }
      val client = InstallReferrerClient.newBuilder(context).build()
      val completed = AtomicBoolean(false)
      val handler = Handler(Looper.getMainLooper())
      fun finish(value: String?, retry: Boolean = false) {
        if (!completed.compareAndSet(false, true)) return
        try { client.endConnection() } catch (_: Exception) {}
        if (retry) promise.reject("E_REFERRER", "Install referrer temporarily unavailable", null)
        else promise.resolve(value)
      }
      val timeout = Runnable { finish(null, true) }
      handler.postDelayed(timeout, 3000)
      fun complete(value: String?, retry: Boolean = false) {
        handler.removeCallbacks(timeout)
        finish(value, retry)
      }
      try {
        client.startConnection(object : InstallReferrerStateListener {
          override fun onInstallReferrerSetupFinished(responseCode: Int) {
            when (responseCode) {
              InstallReferrerClient.InstallReferrerResponse.OK -> {
                try {
                  val details = client.installReferrer
                  // Do not replay old attribution after a long-delayed app launch.
                  val age = System.currentTimeMillis() / 1000 - details.installBeginTimestampSeconds
                  complete(if (age in 0L..604800L) details.installReferrer else null)
                } catch (_: Exception) { complete(null, true) }
              }
              InstallReferrerClient.InstallReferrerResponse.FEATURE_NOT_SUPPORTED,
              InstallReferrerClient.InstallReferrerResponse.PERMISSION_ERROR -> complete(null)
              else -> complete(null, true)
            }
          }
          override fun onInstallReferrerServiceDisconnected() { complete(null, true) }
        })
      } catch (_: Exception) { complete(null, true) }
    }
  }
}
