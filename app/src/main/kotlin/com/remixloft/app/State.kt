package com.remixloft.app

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

data class Toast(val id: Int, val text: String, val bad: Boolean)

/** Everything the whole app shares: who is signed in, messages at the bottom, the sign-in sheet. */
object Session {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    var me by mutableStateOf<Me?>(null)
    var ready by mutableStateOf(false)
    var askAuth by mutableStateOf(false)
    /** Goes up whenever a message or notification arrives, so open screens can reload. */
    var ticks by mutableIntStateOf(0)
    val toasts = mutableStateListOf<Toast>()
    private var hub: Live? = null
    private var hubFor: String? = null
    private var n = 0

    suspend fun refresh() {
        try { me = get<MeBox>("/me").user; ready = true } catch (e: ApiError) { ready = true; if (e.status != 0) me = null }
        if (hubFor != me?.id) {
            hub?.close(); hubFor = me?.id
            hub = me?.let { Live("/live") { ticks++; scope.launch { refresh() } } }
        }
    }
    fun toast(text: String, bad: Boolean = false) {
        val t = Toast(++n, text.trimEnd('.'), bad)
        toasts.add(t); while (toasts.size > 2) toasts.removeAt(0)
        scope.launch { delay(if (bad) 6000 else 3000); toasts.remove(t) }
    }
}
fun toast(text: String, bad: Boolean = false) = Session.toast(text, bad)
/** True when signed in. Otherwise opens the sign-in sheet. */
fun signedIn(): Boolean { if (Session.me != null) return true; Session.askAuth = true; return false }
/** Runs something that can fail and tells the person why if it does. Keeps going if the screen closes. */
fun attempt(after: () -> Unit = {}, f: suspend () -> Unit) = Session.scope.launch {
    try { f() } catch (e: CancellationException) { throw e } catch (e: Exception) { toast((e as? ApiError)?.message ?: "Something went wrong. Try again.", true) } finally { after() }
}
