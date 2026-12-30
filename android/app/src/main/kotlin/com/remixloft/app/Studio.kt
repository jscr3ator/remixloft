package com.remixloft.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.ContentValues
import android.provider.MediaStore
import android.os.Environment
import android.util.Base64
import android.widget.Toast
import android.view.WindowManager
import org.json.JSONObject
import org.json.JSONArray
import java.io.ByteArrayInputStream
import java.io.OutputStream
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebResourceError
import android.webkit.RenderProcessGoneDetail
import android.webkit.PermissionRequest
import android.webkit.JsResult
import android.webkit.JsPromptResult
import android.webkit.ValueCallback
import android.webkit.MimeTypeMap
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.WebMessageCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import java.util.concurrent.Executors
import java.util.UUID
import android.provider.OpenableColumns
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import kotlinx.serialization.Serializable

@Serializable private data class CloudProject(val id: String, val title: String, val updated_at: Long, val mine: Int, val members: Int = 1)

private var cachedCloud by mutableStateOf<List<CloudProject>>(emptyList())
private var cachedCloudFor: String? = null

@Composable fun LibraryScreen() {
    val go = LocalGo.current
    var cloud by remember(Session.me?.id) { mutableStateOf(if (cachedCloudFor == Session.me?.id) cachedCloud else emptyList()) }
    var cloudError by remember { mutableStateOf("") }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> if (uris.isNotEmpty()) { StudioHost.importFiles(uris); go("studio/new") } }
    var selected by remember { mutableStateOf<JSONObject?>(null) }
    var confirm by remember { mutableStateOf("") }
    var reload by remember { mutableIntStateOf(0) }
    LaunchedEffect(Session.me?.id, reload) { if (Session.me != null) { try { cloud = get<List<CloudProject>>("/projects"); cachedCloud = cloud; cachedCloudFor = Session.me?.id; cloudError = "" } catch (e: Exception) { cloudError = e.message ?: "Something went wrong" } } else { cloud = emptyList(); cachedCloud = cloud; cachedCloudFor = null; cloudError = "" }; StudioHost.command("projects") }
    val obj = runCatching { JSONObject(StudioHost.local) }.getOrDefault(JSONObject())
    val array = obj.optJSONArray("projects") ?: JSONArray()
    val locals = (0 until array.length()).map { array.getJSONObject(it) }
    val entries = locals.map { p -> Triple(p, cloud.find { it.id == p.optString("cloudId") }, p.optLong("updatedAt")) } + cloud.filter { c -> locals.none { it.optString("cloudId") == c.id } }.map { c -> Triple(null, c, c.updated_at) }
    LazyColumn(Modifier.fillMaxSize()) {
        item { Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Txt("Your projects", T.title, modifier = Modifier.weight(1f))
            IconBtn(R.drawable.i_wrench, "Tools") { go("tools") }
            IconBtn(R.drawable.i_upload, "Import") { picker.launch(arrayOf("audio/*", "application/zip", "audio/midi", "application/octet-stream")) }
        } }
        if (cloudError.isNotEmpty()) item { Txt(cloudError, T.body, C.bad, Modifier.padding(16.dp)) }
        if (entries.isEmpty() && cloudError.isEmpty()) item { Empty("No projects yet") { Btn("Start one", solid = true) { go("studio/new") } } }
        items(entries.sortedByDescending { it.third }) { (p, c, time) ->
            val title = p?.optString("title") ?: c!!.title
            val path = if (p != null) "studio/${p.getString("id")}" else "studio/cloud/${c!!.id}"
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { Line(title, sub = "${ago(time)} · ${if (p != null && p.optString("cloudId").isEmpty()) "Saved only on this phone" else if (c != null && c.members > 1) "Shared" else if (p != null) "Device and cloud" else "Cloud"}", onClick = { go(path) }) }
                IconBtn(R.drawable.i_ellipsis_vertical, "Project options") { selected = JSONObject().put("title", title).put("path", path).put("local", p?.optString("id") ?: "").put("cloud", c?.id ?: p?.optString("cloudId") ?: "").put("mine", c?.mine ?: 0) }
            }
        }
        if (locals.isNotEmpty()) item { Txt("Storage used: ${fileSize(obj.optLong("bytes"))}", T.small, C.mute, Modifier.padding(16.dp)) }
    }
    selected?.let { p -> Sheet(p.optString("title"), { selected = null }) {
        Line("Open") { selected = null; go(p.getString("path")) }
        if (p.optString("local").isNotEmpty()) Line("Duplicate") { StudioHost.command("duplicate", p.getString("local")); selected = null }
        if (p.optString("local").isNotEmpty()) Line("Remove from this device", bad = true) { confirm = "device" }
        if (p.optString("cloud").isNotEmpty()) Line(if (p.optInt("mine") != 0) "Delete cloud copy" else "Leave project", bad = true) { confirm = "cloud" }
    } }
    if (confirm.isNotEmpty()) selected?.let { p ->
        // Read now: the dialog clears `confirm` before it runs the answer, and the two answers delete different things.
        val action = confirm; val title = p.optString("title"); val mine = p.optInt("mine") != 0; val cloudId = p.optString("cloud")
        val warning = if (confirm == "device") "Remove \"$title\" from this device?" + (if (cloudId.isNotEmpty()) " The cloud copy stays." else " There's no other copy, and this can't be undone.") else if (mine) "Delete the cloud copy of \"$title\" for everyone in it? This can't be undone." else "Leave \"$title\"?"
        Confirm(if (confirm == "device") "Remove from this device" else if (mine) "Delete cloud copy" else "Leave project", warning, if (confirm == "device") "Remove" else if (mine) "Delete" else "Leave", { confirm = "" }) {
            confirm = ""; selected = null
            if (action == "device") StudioHost.command("remove", p.getString("local")) else if (action == "cloud" && cloudId.isNotEmpty()) attempt { act(if (mine) "/projects/$cloudId" else "/projects/$cloudId/members/${Session.me!!.id}", method = "DELETE"); StudioHost.command("unlink", cloudId); reload++ }
        }
    }
}

internal data class WebDialog(val message: String, val prompt: Boolean, val confirm: Boolean, val value: String, val result: JsResult)

internal object StudioHost {
    var local by mutableStateOf("{\"projects\":[],\"bytes\":0}")
    var view by mutableStateOf<WebView?>(null)
    var loading by mutableStateOf(true)
    var failed by mutableStateOf(false)
    var unsupported by mutableStateOf(false)
    var dialog by mutableStateOf<WebDialog?>(null)
    var leave: () -> Unit = {}
    var go: (String) -> Unit = {}
    var awake: (Boolean) -> Unit = {}
    var askMic: (() -> Unit)? = null
    var choose: ((WebChromeClient.FileChooserParams) -> Unit)? = null
    var files: ValueCallback<Array<Uri>>? = null
    var permission: PermissionRequest? = null
    var current = "/app"
    var visible = false
    var theme = "dark"
    private var desired = "/app"
    private var pendingImport: String? = null
    private val imports = java.util.concurrent.ConcurrentHashMap<String, Pair<Uri, String>>()
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val late = Runnable { if (loading) { failed = true; loading = false } }
    private var output: OutputStream? = null
    private var download: Uri? = null
    private lateinit var app: android.content.Context
    private fun same(u: Uri): Boolean { val s = Uri.parse(SITE); return u.scheme == s.scheme && u.host == s.host && u.port == s.port }
    private val waiting = mutableListOf<Pair<String, String>>()
    /** Changes to saved projects wait for the page. The rest only make sense right now, and opening is sent again once it's ready. */
    fun command(kind: String, data: String = "") {
        if (loading || view == null) { if (kind in setOf("duplicate", "remove", "unlink")) { waiting += kind to data; if (view == null && ::app.isInitialized) create() }; return }
        run(kind, data)
    }
    private fun run(kind: String, data: String) { view?.evaluateJavascript("window.nativeCommand && window.nativeCommand(${JSONObject.quote(kind)},${JSONObject.quote(data)})", null) }
    fun preload(ctx: android.content.Context) { app = ctx.applicationContext; local = app.getSharedPreferences("studio", 0).getString("projects", local) ?: local; main.postDelayed({ create() }, 1500) }
    fun importFiles(uris: List<Uri>) {
        imports.clear()
        val id = UUID.randomUUID().toString(); val list = JSONArray()
        uris.forEachIndexed { i, uri ->
            val type = app.contentResolver.getType(uri) ?: "application/octet-stream"
            val name = runCatching { app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } }.getOrNull() ?: "file-$i"
            val path = "/__native/import/$id/$i"; imports[path] = uri to type
            list.put(JSONObject().put("url", SITE + path).put("name", name).put("type", type))
        }
        pendingImport = list.toString()
    }
    private fun intercept(request: WebResourceRequest): WebResourceResponse? {
        val uri = request.url
        if (!same(uri)) return WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(ByteArray(0)))
        if (uri.path.orEmpty().startsWith("/__native/import/")) {
            val entry = imports[uri.path] ?: return WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            return try { WebResourceResponse(entry.second, null, app.contentResolver.openInputStream(entry.first)) } catch (_: Exception) { WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0))) }
        }
        return null
    }
    private fun abort() { runCatching { output?.close() }; output = null; download?.let { runCatching { app.contentResolver.delete(it, null, null) } }; download = null }
    private fun handleMessage(kind: String, data: String, reply: JavaScriptReplyProxy) {
        if (kind.startsWith("download")) {
            io.execute {
                try {
                    when (kind) {
                        "downloadStart" -> { abort(); val j = JSONObject(data); val values = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, j.getString("name").substringAfterLast('/')); put(MediaStore.Downloads.MIME_TYPE, j.optString("type").ifBlank { "application/octet-stream" }); put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS); put(MediaStore.Downloads.IS_PENDING, 1) }; download = app.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("Download failed"); output = app.contentResolver.openOutputStream(download!!) ?: error("Download failed") }
                        "downloadChunk" -> (output ?: error("Download failed")).write(Base64.decode(data, Base64.DEFAULT))
                        "downloadEnd" -> { output?.close(); output = null; val u = download ?: error("Download failed"); app.contentResolver.update(u, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null); download = null; main.post { toast("Saved to Downloads") } }
                        "downloadAbort" -> abort()
                    }
                    if (kind != "downloadAbort") main.post { reply.postMessage("ok") }
                } catch (_: Exception) { abort(); main.post { toast("Could not save to Downloads", true); reply.postMessage("error") } }
            }; return
        }
        when (kind) {
            "projects" -> { runCatching { JSONObject(data) }.onSuccess { local = data; app.getSharedPreferences("studio", 0).edit().putString("projects", data).apply() } }
            "at" -> current = data
            // Sent once the page can take commands, which is a little after it has loaded.
            "ready" -> { loading = false; waiting.toList().also { waiting.clear() }.forEach { (k, d) -> run(k, d) }; command("theme", theme); command("projects"); if (visible) { val pending = pendingImport; if (pending != null) command("import", pending) else if (desired != "/app") command("open", desired) } }
            "route" -> { val u = Uri.parse(SITE + data); if (u.path == "/library") leave() else routeOf(u)?.let(go) }
            "leave" -> leave()
            "auth" -> Session.askAuth = true
            "awake" -> awake(data == "true")
            "error" -> toast(data, true)
            "imported" -> { imports.clear(); pendingImport = null }
            "share" -> app.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, data), "Share").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
    private fun create() {
        if (view != null) return
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) { unsupported = true; return }
        loading = true; failed = false
        val w = WebView(android.content.MutableContextWrapper(app)); view = w
        // Without a size of its own the page is told it has no height, and draws nothing.
        w.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        w.setBackgroundColor(android.graphics.Color.TRANSPARENT)
        // The screen around it already leaves room for the system bars, so the page mustn't add it again.
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(w) { _, _ -> androidx.core.view.WindowInsetsCompat.CONSUMED }
        w.settings.apply { javaScriptEnabled = true; domStorageEnabled = true; allowFileAccess = false; allowContentAccess = false; mediaPlaybackRequiresUserGesture = false }
        WebViewCompat.addWebMessageListener(w, "RemixNative", setOf(SITE)) { _, message: WebMessageCompat, origin, isMainFrame, reply ->
            if (isMainFrame && same(origin)) runCatching { val j = JSONObject(message.data ?: ""); handleMessage(j.getString("kind"), j.optString("data"), reply) }
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE) && WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) {
            ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(object : ServiceWorkerClientCompat() { override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = intercept(request) })
        }
        w.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = intercept(request)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (!same(u)) { if (request.isForMainFrame) runCatching { app.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }; return true }
                if (request.isForMainFrame && u.path != "/app" && !u.path.orEmpty().startsWith("/studio/") && u.path != "/tools") { routeOf(u)?.let(go); return true }
                return false
            }
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) { loading = true; failed = false; main.removeCallbacks(late); main.postDelayed(late, 25_000) }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) { if (request.isForMainFrame) { failed = true; loading = false } }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { val path = current; val context = (view.context as? android.content.MutableContextWrapper)?.baseContext; (view.parent as? ViewGroup)?.removeView(view); runCatching { view.destroy() }; StudioHost.view = null; desired = if (path == "/app") desired else path; runCatching { create(); if (visible && context != null) (StudioHost.view?.context as? android.content.MutableContextWrapper)?.baseContext = context }.onFailure { failed = true; loading = false }; return true }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(webView: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean { files?.onReceiveValue(null); files = callback; choose?.invoke(params) ?: run { callback.onReceiveValue(null); files = null }; return true }
            override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean { if (visible && same(Uri.parse(url))) dialog = WebDialog(message, false, false, "", result) else result.cancel(); return true }
            override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean { if (visible && same(Uri.parse(url))) dialog = WebDialog(message, false, true, "", result) else result.cancel(); return true }
            override fun onJsPrompt(view: WebView, url: String, message: String, defaultValue: String, result: JsPromptResult): Boolean { if (visible && same(Uri.parse(url))) dialog = WebDialog(message, true, true, defaultValue, result) else result.cancel(); return true }
            override fun onPermissionRequest(request: PermissionRequest) {
                if (!same(request.origin) || request.resources.any { it != PermissionRequest.RESOURCE_AUDIO_CAPTURE && it != PermissionRequest.RESOURCE_MIDI_SYSEX }) { request.deny(); return }
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources || ContextCompat.checkSelfPermission(app, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) request.grant(request.resources)
                else { permission = request; askMic?.invoke() ?: run { permission = null; request.deny() } }
            }
            override fun onPermissionRequestCanceled(request: PermissionRequest) { if (permission == request) permission = null }
        }
        w.loadUrl(SITE + "/app")
    }
    fun open(ctx: android.content.Context, path: String) { if (!::app.isInitialized) app = ctx.applicationContext; desired = path; create(); (view?.context as? android.content.MutableContextWrapper)?.baseContext = ctx; if (!loading && !failed) { if (pendingImport != null) command("import", pendingImport!!) else command("open", path); command("theme", theme) } }
}

@Composable fun StudioScreen(path: String, onBack: () -> Unit) {
    val ctx = LocalContext.current; val go = LocalGo.current; val owner = LocalLifecycleOwner.current
    val dark = if (Look.theme == "") androidx.compose.foundation.isSystemInDarkTheme() else Look.theme != "light"
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val data = result.data; val uris = if (result.resultCode != Activity.RESULT_OK || data == null) null else data.clipData?.let { c -> Array(c.itemCount) { c.getItemAt(it).uri } } ?: data.data?.let { arrayOf(it) }
        StudioHost.files?.onReceiveValue(uris); StudioHost.files = null
    }
    val mic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> StudioHost.permission?.let { if (granted) it.grant(it.resources) else it.deny() }; StudioHost.permission = null }
    DisposableEffect(go, owner, path) {
        StudioHost.visible = true; // Close the studio before going anywhere else, or its tab would reopen it the next time it's tapped.
        StudioHost.go = { onBack(); go(it) }; StudioHost.leave = { onBack(); go("library") }
        val activity = ctx as? Activity
        StudioHost.awake = { on -> if (on) activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        StudioHost.askMic = { mic.launch(Manifest.permission.RECORD_AUDIO) }
        StudioHost.choose = { p ->
            val types = p.acceptTypes.flatMap { it.split(",") }.map { it.trim() }.filter { it.isNotEmpty() }.map { if (it.startsWith(".")) MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.drop(1).lowercase()) ?: "*/*" else it }.ifEmpty { listOf("*/*") }
            picker.launch(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(if (types.size == 1) types[0] else "*/*").putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray()).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE))
        }
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) StudioHost.command("pause") }
        owner.lifecycle.addObserver(observer); StudioHost.open(ctx, path)
        onDispose {
            owner.lifecycle.removeObserver(observer); StudioHost.command("pause"); StudioHost.visible = false; StudioHost.awake(false); StudioHost.awake = {}; StudioHost.go = {}; StudioHost.leave = {}; StudioHost.choose = null; StudioHost.askMic = null
            StudioHost.dialog?.result?.cancel(); StudioHost.dialog = null
            StudioHost.files?.onReceiveValue(null); StudioHost.files = null; StudioHost.permission?.deny(); StudioHost.permission = null
            (StudioHost.view?.context as? android.content.MutableContextWrapper)?.baseContext = ctx.applicationContext
        }
    }
    LaunchedEffect(dark) { StudioHost.theme = if (dark) "dark" else "light"; StudioHost.command("theme", StudioHost.theme) }
    LaunchedEffect(Session.me?.id) { StudioHost.command("refresh") }
    BackHandler { if (StudioHost.unsupported || StudioHost.failed || StudioHost.loading) onBack() else StudioHost.command("back") }
    Box(Modifier.fillMaxSize().background(C.ground).systemBarsPadding().imePadding()) {
        val web = StudioHost.view
        if (web != null) key(web) { AndroidView(factory = { (web.parent as? ViewGroup)?.removeView(web); web }, modifier = Modifier.fillMaxSize()) }
        if (StudioHost.unsupported) Empty("Update Android System WebView to open the studio")
        else if (StudioHost.loading) Box(Modifier.fillMaxSize().background(C.ground), Alignment.Center) { Loading() }
        else if (StudioHost.failed) Empty("Couldn't load studio", action = { Btn("Try again") { web?.loadUrl(SITE + "/app") } })
    }
    StudioHost.dialog?.let { d ->
        var value by remember(d) { mutableStateOf(d.value) }
        val cancel = { d.result.cancel(); StudioHost.dialog = null }
        Sheet("", cancel) {
            Txt(d.message, T.body)
            if (d.prompt) Field("", value, { value = it })
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (d.confirm) Btn("Cancel", Modifier.weight(1f), onClick = cancel)
                Btn("OK", Modifier.weight(1f), solid = true) { if (d.prompt) (d.result as JsPromptResult).confirm(value) else d.result.confirm(); StudioHost.dialog = null }
            }
        }
    }
}
