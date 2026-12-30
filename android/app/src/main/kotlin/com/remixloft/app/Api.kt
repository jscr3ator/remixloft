package com.remixloft.app

import android.webkit.CookieManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.IOException
import java.security.MessageDigest
import java.text.Normalizer
import java.util.concurrent.TimeUnit
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class ApiError(message: String, val status: Int) : Exception(message)

val SITE: String = BuildConfig.SITE
val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }
fun assetUrl(id: String) = "$SITE/api/assets/$id"

/** Signing in here also signs in the studio, because both read the same cookie store. */
val http: OkHttpClient by lazy {
    OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).writeTimeout(120, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val req = chain.request()
            // Only ever sent to our own server.
            if (!req.url.toString().startsWith("$SITE/")) return@addInterceptor chain.proceed(req)
            val jar = CookieManager.getInstance()
            val b = req.newBuilder().header("Origin", SITE)
            jar.getCookie(SITE)?.let { b.header("Cookie", it) }
            chain.proceed(b.build()).also { r -> r.headers("Set-Cookie").forEach { jar.setCookie(SITE, it) }; if (r.headers("Set-Cookie").isNotEmpty()) jar.flush() }
        }.build()
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { k ->
    k.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) = k.resume(response) { response.close() }
        override fun onFailure(call: Call, e: IOException) = k.resumeWithException(ApiError("You're offline.", 0))
    })
}

private val JSON = "application/json".toMediaType()
/** The raw reply. Prefer [get], [send] or [put]. */
suspend fun call(path: String, method: String = "GET", body: RequestBody? = null): String = withContext(Dispatchers.IO) {
    val needsBody = method == "POST" || method == "PUT" || method == "PATCH"
    http.newCall(Request.Builder().url("$SITE/api$path").method(method, body ?: if (needsBody) ByteArray(0).toRequestBody() else null).build()).await().use { r ->
        val text = try { r.body?.string().orEmpty() } catch (e: IOException) { throw ApiError("You're offline.", 0) }
        if (!r.isSuccessful) throw ApiError(runCatching { json.parseToJsonElement(text).jsonObject["error"]!!.jsonPrimitive.content }.getOrDefault("Something went wrong. Try again."), r.code)
        text
    }
}
suspend inline fun <reified T> get(path: String): T = decode(call(path))
/** Sends JSON made of plain pairs: `send<IdBox>("/groups", "name" to name, "about" to about)`. */
suspend inline fun <reified T> send(path: String, vararg body: Pair<String, Any?>, method: String = "POST"): T = decode(call(path, method, obj(*body)))
/** Like [send] when the reply doesn't matter. */
suspend fun act(path: String, vararg body: Pair<String, Any?>, method: String = "POST") { call(path, method, if (body.isEmpty()) null else obj(*body)) }
inline fun <reified T> decode(text: String): T = try { json.decodeFromString<T>(text) } catch (e: IllegalArgumentException) { throw ApiError("The server sent something this version can't read. Update the app.", 0) }

fun obj(vararg body: Pair<String, Any?>): RequestBody = JsonObject(body.associate { (k, v) -> k to toJson(v) }).toString().toRequestBody(JSON)
private fun toJson(v: Any?): JsonElement = when (v) {
    null -> JsonNull; is JsonElement -> v; is Boolean -> JsonPrimitive(v); is Number -> JsonPrimitive(v)
    is List<*> -> kotlinx.serialization.json.JsonArray(v.map(::toJson)); else -> JsonPrimitive(v.toString())
}

private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
/** Uploads a file to the signed-in account and returns its id. The server only takes images up to 1 MB. */
suspend fun upload(bytes: ByteArray, mime: String): String {
    val hash = withContext(Dispatchers.Default) { hex(MessageDigest.getInstance("SHA-256").digest(bytes)) }
    return decode<IdBox>(call("/assets/$hash", "PUT", bytes.toRequestBody(mime.toMediaType()))).id
}
/** Stretches the password on this phone; the server never sees it. Must match passwordKey in the site's api.ts. */
suspend fun passwordKey(username: String, password: String): String = withContext(Dispatchers.Default) {
    val spec = PBEKeySpec(Normalizer.normalize(password, Normalizer.Form.NFKC).toCharArray(), "remixloft:${username.lowercase()}".toByteArray(), 600_000, 256)
    hex(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded)
}

/** A connection that comes back by itself until closed. */
class Live(private val path: String, private val onMessage: (String) -> Unit) {
    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    private var ws: WebSocket? = null
    private var tries = 0
    private var done = false
    private val pinger = object : Runnable { override fun run() { ws?.send("ping"); if (!done) main.postDelayed(this, 30_000) } }
    init { connect(); main.postDelayed(pinger, 30_000) }
    private fun connect() {
        ws = http.newWebSocket(Request.Builder().url("$SITE/api$path").build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { tries = 0 }
            override fun onMessage(webSocket: WebSocket, text: String) { if (text != "pong") main.post { if (!done) onMessage(text) } }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null); if (code < 4000) again() }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = again()
        })
    }
    private fun again() { main.post { if (!done) main.postDelayed({ if (!done) connect() }, minOf(30_000L, 1000L shl minOf(tries++, 5))) } }
    fun close() { done = true; main.removeCallbacks(pinger); ws?.close(1000, null) }
}
