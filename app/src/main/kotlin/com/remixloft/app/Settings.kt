package com.remixloft.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

@Serializable private data class BlockStatus(@Serializable(Flag::class) val blocked: Boolean = false)
@Serializable private data class RecoveryCode(val code: String = "")
@Serializable private data class AdminReport(
    val id: String = "", val kind: String = "", val reason: String = "", val detail: String = "",
    val reporter: String = "", val target: String? = null, val target_id: String = "", val created_at: Long = 0,
)

private fun openUrl(ctx: Context, url: String) {
    try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    catch (e: Exception) { toast("Couldn't open the link", true) }
}

private fun mailto(ctx: Context, address: String) {
    try { ctx.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$address"))) }
    catch (e: Exception) { toast("No email app found", true) }
}

@Composable
private fun Gauge(used: Long, cap: Long) {
    val fraction = if (cap > 0) (used.toFloat() / cap.toFloat()).coerceIn(0f, 1f) else 0f
    Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(C.raise)) {
        Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().clip(RoundedCornerShape(3.dp)).background(C.soft))
    }
}

@Composable
private fun Spin() = CircularProgressIndicator(Modifier.size(18.dp), C.mute, strokeWidth = 2.dp)

@Composable
private fun ThemeSection() {
    val ctx = LocalContext.current
    Section("Appearance")
    Column(Modifier.padding(horizontal = 16.dp)) {
        Tabs(listOf("" to "System", "dark" to "Dark", "light" to "Light"), Look.theme) { t ->
            ctx.getSharedPreferences("look", 0).edit().putString("theme", t).apply()
            Look.theme = t
        }
    }
}

@Composable
private fun LinksSection(admin: Boolean) {
    val go = LocalGo.current
    Section("More")
    Column(Modifier.padding(horizontal = 16.dp)) {
        Line("Tools", R.drawable.i_wrench) { go("tools") }
        Line("Support", R.drawable.i_circle_help) { go("support") }
        Line("Our promise", R.drawable.i_heart_handshake) { go("doc/promise") }
        Line("Terms", R.drawable.i_globe) { go("doc/terms") }
        Line("Privacy", R.drawable.i_lock) { go("doc/privacy") }
        Line("Copyright", R.drawable.i_flag) { go("doc/copyright") }
        Line("Rules", R.drawable.i_shield) { go("doc/rules") }
        Line("Credits", R.drawable.i_heart) { go("credits") }
        if (admin) Line("Moderation", R.drawable.i_ban) { go("admin") }
    }
    Txt("Version ${BuildConfig.VERSION_NAME}", T.small, C.mute, Modifier.padding(horizontal = 16.dp).padding(top = 24.dp))
}

@Composable
fun SettingsScreen(onBack: () -> Unit) {
    val me = Session.me
    Column(Modifier.fillMaxSize()) {
        TopBar("Settings", onBack)
        if (me == null) SignedOutSettings() else SignedInSettings(me)
    }
}

@Composable
private fun SignedOutSettings() {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 32.dp)) {
        Btn("Sign in or create an account", Modifier.padding(horizontal = 16.dp).padding(top = 16.dp), solid = true) { signedIn() }
        ThemeSection()
        LinksSection(admin = false)
    }
}

@Composable
private fun SignedInSettings(me: Me) {
    val ctx = LocalContext.current
    val go = LocalGo.current
    val blocked = rememberLoaded(me.id) { get<List<Person>>("/blocks") }
    val storage = rememberLoaded(me.id) { get<Storage>("/storage") }
    var mail by remember { mutableStateOf(false) }
    var passwordSheet by remember { mutableStateOf(false) }
    var rescue by remember { mutableStateOf(false) }
    var delete by remember { mutableStateOf(false) }
    var signingOut by remember { mutableStateOf(false) }
    var unblocking by remember { mutableStateOf(setOf<String>()) }
    var advBusy by remember { mutableStateOf(false) }

    Box(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 32.dp)) {
            item(key = "profile") { key(me.id) { ProfileForm(me) } }

            item(key = "reset") {
                Section("Password reset")
                if (me.email.isNotEmpty()) {
                    Txt(me.email + if (me.email_ok) "" else " · not confirmed", T.body, C.soft, Modifier.padding(horizontal = 16.dp).padding(bottom = 10.dp))
                }
                Column(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp)) {
                    Btn(if (me.email.isEmpty()) "Add your email" else if (me.email_ok) "Change email" else "Change or resend", solid = me.email.isEmpty()) { mail = true }
                    Btn("Get a recovery code") { rescue = true }
                }
            }

            item(key = "appearance") { ThemeSection() }

            item(key = "studio") {
                Section("Studio")
                val on = me.advanced
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp).heightIn(min = 52.dp).clickable(enabled = !advBusy, role = Role.Switch) {
                        if (advBusy) return@clickable
                        val next = !on
                        val before = Session.me
                        Session.me = me.copy(advanced = next)
                        advBusy = true
                        attempt({ advBusy = false }) {
                            try { act("/me/advanced", "on" to next, method = "PATCH") }
                            catch (e: Exception) { Session.me = before; throw e }
                        }
                    },
                    Arrangement.SpaceBetween, Alignment.CenterVertically,
                ) {
                    Txt("Advanced mode", T.strong)
                    Box(Modifier.size(width = 42.dp, height = 24.dp).clip(RoundedCornerShape(12.dp)).background(if (on) C.solid else C.raise), Alignment.Center) {
                        Row(Modifier.fillMaxSize().padding(3.dp), horizontalArrangement = if (on) Arrangement.End else Arrangement.Start, verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(18.dp).clip(CircleShape).background(if (on) C.onSolid else C.mute))
                        }
                    }
                }
            }

            item(key = "space") {
                Section("Your cloud space")
                Show(storage) { s ->
                    Column(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp)) {
                        Gauge(s.mine, s.quota)
                        Txt("${fileSize(s.mine)} of ${fileSize(s.quota)} used", T.small, C.mute)
                    }
                }
            }

            item(key = "account") {
                Section("Account")
                Column(Modifier.padding(horizontal = 16.dp)) {
                    Line("Change password", R.drawable.i_lock) { passwordSheet = true }
                    Line("Sign out", R.drawable.i_log_out, end = { if (signingOut) Spin() }) {
                        if (signingOut) return@Line
                        signingOut = true
                        attempt({ signingOut = false }) {
                            act("/logout")
                            Session.refresh()
                            go("home")
                        }
                    }
                    Line("Delete account", R.drawable.i_trash_2, bad = true) { delete = true }
                }
            }

            val list = blocked.data
            if (!list.isNullOrEmpty()) {
                item(key = "blocked-title") { Section("Blocked") }
                items(list, key = { "blocked-${it.id}" }) { p ->
                    PersonRow(p, onOpen = { go("user/${p.username}") }, end = {
                        Btn("Unblock", busy = p.username in unblocking) {
                            if (p.username in unblocking) return@Btn
                            unblocking = unblocking + p.username
                            attempt({ unblocking = unblocking - p.username }) {
                                val r = send<BlockStatus>("/users/${Uri.encode(p.username)}/block")
                                if (r.blocked) throw ApiError("Couldn't unblock.", 0)
                                blocked.data = blocked.data?.filter { it.username != p.username }
                            }
                        }
                    })
                }
            } else if (blocked.error.isNotEmpty() && list == null) {
                item(key = "blocked-err") {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(vertical = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                        Txt(blocked.error, T.small, C.mute, Modifier.weight(1f))
                        Btn("Try again", small = true) { blocked.reload() }
                    }
                }
            }

            item(key = "links") { LinksSection(admin = me.admin) }
        }

        if (mail) EmailSheet(me) { mail = false }
        if (passwordSheet) PasswordSheet(me) { passwordSheet = false }
        if (rescue) RecoverySheet(me) { rescue = false }
        if (delete) DeleteSheet(me, onClose = { delete = false }, onDone = { go("home") })
    }
}

@Composable
private fun ProfileForm(me: Me) {
    val ctx = LocalContext.current
    var name by remember(me.id) { mutableStateOf(me.display_name) }
    var bio by remember(me.id) { mutableStateOf(me.bio) }
    var tip by remember(me.id) { mutableStateOf(me.tip_url) }
    var picked by remember(me.id) { mutableStateOf<Uri?>(null) }
    var busy by remember { mutableStateOf(false) }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { if (it != null) picked = it }

    Section("Profile")
    Column(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(14.dp)) {
        Row(Modifier, Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
            if (picked != null) AsyncImage(picked, null, Modifier.size(64.dp).clip(CircleShape), contentScale = ContentScale.Crop)
            else Avatar(me.username, me.avatar_id, 64.dp)
            Btn("Change picture", icon = R.drawable.i_camera) { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
        }
        Field("Name", name, { name = it }, max = 40, caps = true, enabled = !busy)
        Field("Bio", bio, { bio = it }, lines = 3, max = 400, caps = true, enabled = !busy)
        Field("Tip link", tip, { tip = it }, hint = "https://", max = 200, type = KeyboardType.Uri, enabled = !busy)
        Btn("Save profile", solid = true, busy = busy, enabled = name.isNotBlank()) {
            busy = true
            attempt({ busy = false }) {
                val id = picked?.let { upload(shrink(ctx, it, 400), "image/jpeg") } ?: me.avatar_id
                act("/me", "display_name" to name, "bio" to bio, "tip_url" to tip, "avatar_id" to id, method = "PATCH")
                picked = null
                Session.refresh()
                toast("Saved")
            }
        }
    }
}

@Composable
private fun EmailSheet(me: Me, onClose: () -> Unit) {
    var email by remember { mutableStateOf(me.email) }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    Sheet("Your email", onClose) {
        Field("Email", email, { email = it }, type = KeyboardType.Email, max = 200, enabled = !busy)
        Field("Password", password, { password = it }, secret = true, enabled = !busy, action = ImeAction.Done, onDone = null)
        Btn(
            "Save", Modifier.fillMaxWidth(), solid = true, busy = busy,
            enabled = password.isNotEmpty() && (email.isNotBlank() || me.email.isNotBlank()),
        ) {
            busy = true
            attempt({
                busy = false
                Session.scope.launch { Session.refresh() }
            }) {
                val key = passwordKey(me.username, password)
                act("/email", "email" to email.trim(), "key" to key)
                onClose()
                toast(if (email.isBlank()) "Email removed" else "Check your inbox to confirm it")
            }
        }
    }
}

@Composable
private fun PasswordSheet(me: Me, onClose: () -> Unit) {
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    Sheet("Change password", onClose) {
        Field("Current password", current, { current = it }, secret = true, enabled = !busy)
        Field("New password", next, { next = it }, secret = true, enabled = !busy)
        Btn("Change password", Modifier.fillMaxWidth(), solid = true, busy = busy, enabled = current.isNotEmpty() && next.length >= 10) {
            busy = true
            attempt({ busy = false }) {
                act("/password", "key" to passwordKey(me.username, current), "new_key" to passwordKey(me.username, next))
                onClose()
                toast("Password changed")
            }
        }
    }
}

@Composable
private fun RecoverySheet(me: Me, onClose: () -> Unit) {
    val ctx = LocalContext.current
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    Sheet("Recovery code", onClose) {
        val made = code
        if (made == null) {
            Txt("Optional. It lets you back in if you forget your password.", T.body, C.soft)
            Field("Password", password, { password = it }, secret = true, enabled = !busy)
            Btn("Make a code", Modifier.fillMaxWidth(), solid = true, busy = busy, enabled = password.isNotEmpty()) {
                busy = true
                attempt({ busy = false }) {
                    val r = send<RecoveryCode>("/recovery-code", "key" to passwordKey(me.username, password))
                    code = r.code.chunked(4).joinToString("-")
                }
            }
        } else {
            Txt("Keep this somewhere safe. It works once, and replaces any code you made before.", T.body, C.soft)
            Box(Modifier.fillMaxWidth().clip(Round8).background(C.raise).padding(horizontal = 14.dp, vertical = 14.dp)) {
                Txt(made, T.mono, C.ink)
            }
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
                Btn("Copy", Modifier.weight(1f)) {
                    val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("Recovery code", made))
                    toast("Copied")
                }
                Btn("Done", Modifier.weight(1f), solid = true) { onClose() }
            }
        }
    }
}

@Composable
private fun DeleteSheet(me: Me, onClose: () -> Unit, onDone: () -> Unit) {
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf(false) }
    Sheet("Delete your account", onClose) {
        Txt("This removes your profile, tracks, comments, messages and cloud projects for good. Projects on this device stay.", T.body, C.soft)
        Field("Password", password, { password = it }, secret = true, enabled = !busy)
        Btn("Delete everything", Modifier.fillMaxWidth(), bad = true, busy = busy, enabled = password.isNotEmpty()) { ask = true }
    }
    if (ask) Confirm("Delete your account?", "This can't be undone.", "Delete", onClose = { ask = false }) {
        busy = true
        attempt({ busy = false }) {
            act("/me", "key" to passwordKey(me.username, password), method = "DELETE")
            Session.refresh()
            toast("Your account is deleted")
            onClose()
            onDone()
        }
    }
}

private fun readDoc(ctx: Context, id: String): Pair<String, List<Pair<String, String>>>? = try {
    val root = json.parseToJsonElement(ctx.assets.open("docs.json").bufferedReader().use { it.readText() }).jsonObject
    val arr = root[id]?.jsonArray
    if (arr == null) null else {
        val parts = arr[1].jsonArray.map { p -> val a = p.jsonArray; a[0].jsonPrimitive.content to a[1].jsonPrimitive.content }
        arr[0].jsonPrimitive.content to parts
    }
} catch (e: Exception) { null }

@Composable
fun DocScreen(id: String, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val doc = remember(id) { readDoc(ctx, id) }
    Column(Modifier.fillMaxSize()) {
        TopBar(doc?.first ?: "Not found", onBack)
        if (doc == null) {
            Empty("Not found")
        } else {
            val parts = doc.second
            val dated = id == "terms" || id == "privacy" || id == "copyright" || id == "rules"
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 40.dp)) {
                if (dated) item(key = "dated") {
                    Txt("Last updated 30 December 2026", T.small, C.mute, Modifier.padding(horizontal = 16.dp).padding(bottom = 6.dp))
                }
                itemsIndexed(parts, key = { i, _ -> "p-$i" }) { _, pair ->
                    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(vertical = 10.dp), Arrangement.spacedBy(6.dp)) {
                        Txt(pair.first, T.strong)
                        Txt(pair.second, T.body, C.soft)
                    }
                }
                if (id == "copyright") item(key = "contact") { ContactLine() }
            }
        }
    }
}

@Composable
private fun ContactLine() {
    val ctx = LocalContext.current
    val l = rememberLoaded { get<Storage>("/storage") }
    Show(l) { s ->
        if (s.contact.isNotBlank()) {
            Column(Modifier.padding(horizontal = 16.dp).padding(top = 8.dp)) {
                Line("Write to ${s.contact}", R.drawable.i_mail) { mailto(ctx, s.contact) }
            }
        } else {
            Txt("A contact address hasn't been added yet, so please use Report.", T.body, C.soft, Modifier.padding(horizontal = 16.dp).padding(top = 12.dp))
        }
    }
}

private data class SoundCredit(val what: String, val who: String, val url: String, val license: Pair<String, String>? = null)

private const val CC0 = "https://creativecommons.org/publicdomain/zero/1.0/"

private val Sounds = listOf(
    SoundCredit("Concert grand", "Salamander Grand Piano by Alexander Holm", "https://github.com/sfzinstruments/SalamanderGrandPiano", "CC BY 3.0" to "https://creativecommons.org/licenses/by/3.0/"),
    SoundCredit("Electric piano", "jRhodes3d by Jeffrey Learman", "https://github.com/sfzinstruments/jlearman.jRhodes3d", "CC BY 4.0" to "https://creativecommons.org/licenses/by/4.0/"),
    SoundCredit("Reed piano, Soft electric piano, Electric grand", "E-Pianos by Greg Sullivan", "https://github.com/sfzinstruments/GregSullivan.E-Pianos", "CC BY 3.0" to "https://creativecommons.org/licenses/by/3.0/"),
    SoundCredit("Harp, Marimba, Acoustic kit", "Versilian Studios: VCSL", "https://github.com/sgossner/VCSL"),
    SoundCredit("Upright piano, Pipe organ, Violins, Trumpet, Trombone, Flute", "Versilian Studios: VSCO 2 CE", "https://github.com/sgossner/VSCO-2-CE"),
    SoundCredit("Guitars, Basses, Cello, Sax, Acoustic kit", "Karoryfer Samples", "https://github.com/sfzinstruments"),
    SoundCredit("Nylon guitar", "FreePats", "https://github.com/freepats/spanish-classical-guitar"),
    SoundCredit("808, Trap and Retro kits", "Michael Fischer", "https://github.com/tidalcycles/sounds-tr808-fischer"),
    SoundCredit("808 bass, 808, Trap, House and Retro kits", "MckAudio", "https://github.com/MckAudio/MckSamplePacks"),
)

@Composable
private fun CreditRow(c: SoundCredit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(vertical = 8.dp), Arrangement.spacedBy(2.dp)) {
        Txt(c.what, T.strong)
        Text(buildAnnotatedString {
            val style = TextLinkStyles(SpanStyle(color = C.ink, textDecoration = TextDecoration.Underline))
            withLink(LinkAnnotation.Url(c.url, style)) { append(c.who) }
            append(", ")
            if (c.license != null) {
                withLink(LinkAnnotation.Url(c.license.second, style)) { append(c.license.first) }
                append(", edited")
            } else {
                withLink(LinkAnnotation.Url(CC0, style)) { append("CC0") }
            }
        }, style = T.body, color = C.soft)
    }
}

@Composable
fun CreditsScreen(onBack: () -> Unit) {
    val ctx = LocalContext.current
    Column(Modifier.fillMaxSize()) {
        TopBar("Credits", onBack)
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 40.dp)) {
            item(key = "sounds-title") { Section("Sounds") }
            items(Sounds, key = { it.who }) { CreditRow(it) }
            item(key = "software-title") { Section("Software") }
            item(key = "software") {
                Column(Modifier.padding(horizontal = 16.dp)) {
                    val style = TextLinkStyles(SpanStyle(color = C.ink, textDecoration = TextDecoration.Underline))
                    Text(buildAnnotatedString {
                        append("MP3 export uses ")
                        withLink(LinkAnnotation.Url("https://lame.sourceforge.io/", style)) { append("LAME") }
                        append(". ")
                        withLink(LinkAnnotation.Url("$SITE/licences.txt", style)) { append("All software licences") }
                    }, style = T.body, color = C.soft)
                }
            }
            item(key = "libs-title") { Section("App libraries") }
            item(key = "libs") {
                Column(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(6.dp)) {
                    listOf(
                        "AndroidX and Media3 — Apache 2.0",
                        "Kotlin — Apache 2.0",
                        "OkHttp — Apache 2.0",
                        "Coil — Apache 2.0",
                        "Lucide icons — ISC",
                        "Instrument Sans — SIL OFL 1.1",
                    ).forEach { Txt(it, T.body, C.soft) }
                }
            }
        }
    }
}

@Composable
fun SupportScreen(onBack: () -> Unit) {
    val ctx = LocalContext.current
    val l = rememberLoaded { get<Storage>("/storage") }
    Column(Modifier.fillMaxSize()) {
        TopBar("Support", onBack)
        Show(l) { s ->
            val full = if (s.cap > 0) s.used.toFloat() / s.cap.toFloat() else 0f
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), Arrangement.spacedBy(18.dp)) {
                Txt("Storing posted tracks and synced projects is what costs money.", T.body, C.soft)
                Column(Modifier, Arrangement.spacedBy(10.dp)) {
                    Txt("Shared space", T.section)
                    if (s.cap > 0) Gauge(s.used, s.cap)
                    Txt("${fileSize(s.used)}${if (s.cap > 0) " of ${fileSize(s.cap)}" else ""} used", T.body, C.ink)
                }
                if (s.locked || s.cap > 0) {
                    Txt(
                        (if (s.locked) "Uploads are paused right now." else if (full > 0.9f) "Space is nearly full. New uploads will pause when it runs out." else "Uploads pause if this fills up.") +
                            " Making music, listening and exporting keep working.",
                        T.body, C.soft,
                    )
                }
                if (s.donateUrl.startsWith("https://")) {
                    Btn("Donate toward more space", solid = true, icon = R.drawable.i_heart) { openUrl(ctx, s.donateUrl) }
                } else {
                    Txt("Donations aren't set up yet.", T.body, C.mute)
                }
            }
        }
    }
}

@Composable
fun AdminScreen(onBack: () -> Unit) {
    if (Session.me?.admin != true) {
        Column(Modifier.fillMaxSize()) {
            TopBar("Moderation", onBack)
            Empty("Page not found")
        }
        return
    }
    val storage = rememberLoaded { get<Storage>("/storage") }
    val reports = rememberLoaded { get<List<AdminReport>>("/admin/reports") }
    Column(Modifier.fillMaxSize()) {
        TopBar("Moderation", onBack)
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 40.dp)) {
            item(key = "storage-title") { Section("Storage") }
            item(key = "storage") { AdminStorage(storage) }
            item(key = "reports-title") { Section("Reports") }
            val list = reports.data
            if (list == null && reports.error.isNotEmpty()) {
                item(key = "reports-err") { Empty(reports.error) { Btn("Try again") { reports.reload() } } }
            } else if (list == null) {
                item(key = "reports-loading") { Loading() }
            } else if (list.isEmpty()) {
                item(key = "reports-empty") { Empty("Nothing waiting") }
            } else {
                items(list, key = { it.id }) { r -> AdminReportRow(r) { reports.reload() } }
            }
        }
    }
}

@Composable
private fun AdminStorage(storage: Loaded<Storage>) {
    var busy by remember { mutableStateOf(false) }
    Show(storage) { s ->
        Column(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(10.dp)) {
            if (s.cap > 0) Gauge(s.used, s.cap)
            Txt("${fileSize(s.used)}${if (s.cap > 0) " of ${fileSize(s.cap)}" else ""} · uploads ${if (s.locked) "paused" else "open"}", T.body, C.soft)
            Btn(if (s.locked) "Open uploads" else "Pause all uploads", solid = true, busy = busy) {
                busy = true
                attempt({ busy = false }) {
                    act("/admin/lock", "locked" to !s.locked)
                    storage.reload()
                }
            }
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun AdminReportRow(r: AdminReport, onResolved: () -> Unit) {
    val go = LocalGo.current
    var busy by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    val run: (String) -> Unit = { action ->
        busy = action
        attempt({ busy = "" }) {
            act("/admin/reports/${r.id}/resolve", "action" to action)
            onResolved()
        }
    }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(vertical = 10.dp), Arrangement.spacedBy(6.dp)) {
        Txt(r.reason, T.strong)
        Txt("${r.kind} · ${ago(r.created_at)} · from ${r.reporter}", T.small, C.mute)
        if (r.kind == "post" && r.target != null) {
            Box(Modifier.heightIn(min = 44.dp).clickable { go("track/${r.target_id}") }, Alignment.CenterStart) {
                Txt(r.target, T.strong.copy(textDecoration = TextDecoration.Underline), C.ink)
            }
        } else {
            Txt(r.target ?: "Already gone", T.body, C.soft)
        }
        if (r.detail.isNotEmpty()) Txt(r.detail, T.body, C.soft)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Btn("Dismiss", busy = busy == "dismiss", enabled = busy.isEmpty()) { run("dismiss") }
            if (r.kind != "user") {
                Btn("Hide", busy = busy == "hide", enabled = busy.isEmpty()) { confirm = "hide" }
                Btn("Delete", busy = busy == "delete", enabled = busy.isEmpty()) { confirm = "delete" }
            }
            Btn("Suspend account", busy = busy == "ban", enabled = busy.isEmpty()) { confirm = "ban" }
        }
    }
    if (confirm.isNotEmpty()) {
        val action = confirm
        val title = when (action) { "ban" -> "Suspend account"; "hide" -> "Hide report"; else -> "Delete report" }
        val text = when (action) { "ban" -> "Suspend this account and hide its tracks?"; "hide" -> "Hide this?"; else -> "Delete this for good?" }
        val yes = when (action) { "ban" -> "Suspend"; "hide" -> "Hide"; else -> "Delete" }
        Confirm(title, text, yes, onClose = { confirm = "" }) { confirm = ""; run(action) }
    }
}

@Composable
fun ReportSheet(kind: String, id: String, onClose: () -> Unit) {
    val reasons = listOf(
        "copyright" to "It uses music without permission",
        "abuse" to "Abuse or harassment",
        "spam" to "Spam",
        "other" to "Something else",
    )
    var reason by remember { mutableStateOf("copyright") }
    var detail by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    Sheet("Report", onClose) {
        Txt("What's wrong?", T.small.copy(fontWeight = FontWeight.Medium), C.soft)
        Column {
            reasons.forEach { (rid, label) ->
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(Round8).clickable(enabled = !busy) { reason = rid },
                    Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
                ) {
                    Txt(label, T.body, C.ink, Modifier.weight(1f))
                    if (reason == rid) Ico(R.drawable.i_check, "Selected", 20.dp, C.lit)
                }
            }
        }
        Field("Details", detail, { detail = it }, lines = 3, max = 2000, caps = true, enabled = !busy)
        Btn("Send report", Modifier.fillMaxWidth(), solid = true, busy = busy) {
            busy = true
            attempt({ busy = false }) {
                act("/reports", "kind" to kind, "target_id" to id, "reason" to reason, "detail" to detail)
                toast("Report sent. Thank you")
                onClose()
            }
        }
    }
}
