package com.remixloft.app

import android.graphics.Bitmap
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import coil.imageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

val Round8 = RoundedCornerShape(8.dp)
val Round12 = RoundedCornerShape(12.dp)
val Lines = listOf(0xFFF2A531, 0xFF9D82FF, 0xFF35C4D3, 0xFFFF7A60, 0xFF4CCB7F, 0xFF639DFF, 0xFFF074BB, 0xFFA3B3C2).map { Color(it) }
val Genres = listOf("Hip-hop", "R&B", "Pop", "Rock", "Electronic", "House", "Lo-fi", "Trap", "Indie", "Metal", "Punk", "Jazz", "Folk", "Country", "Latin", "Afrobeats", "Reggae", "Classical", "Ambient", "Gospel", "Experimental", "Spoken word")

fun clock(s: Double) = "${(s / 60).toInt()}:${"%02d".format((s % 60).toInt())}"
fun ago(t: Long): String { val s = (System.currentTimeMillis() - t) / 1000
    return when { s < 60 -> "just now"; s < 3600 -> "${s / 60} min ago"; s < 86400 -> "${s / 3600} h ago"; s < 7 * 86400 -> "${s / 86400} d ago"
else -> java.text.SimpleDateFormat(android.text.format.DateFormat.getBestDateTimePattern(java.util.Locale.getDefault(), if (s > 300 * 86400) "dMMMy" else "dMMM"), java.util.Locale.getDefault()).format(java.util.Date(t)) } }
fun count(n: Int, one: String, many: String = "${one}s") = "%,d %s".format(n, if (n == 1) one else many)
fun fileSize(b: Long) = when { b >= 1L shl 30 -> "%.1f GB".format(b / 1073741824.0); b >= 1 shl 20 -> "${(b / 1048576.0).roundToInt()} MB"; else -> "${(b + 1023) / 1024} KB" }

@Composable fun Txt(text: String, style: TextStyle = T.body, color: Color = Color.Unspecified, modifier: Modifier = Modifier, lines: Int = Int.MAX_VALUE, align: TextAlign? = null) =
    Text(text, modifier, color = color, style = style, maxLines = lines, overflow = TextOverflow.Ellipsis, textAlign = align)
@Composable fun Ico(@DrawableRes id: Int, label: String?, size: Dp = 22.dp, tint: Color = LocalContentColor.current, modifier: Modifier = Modifier) = Icon(painterResource(id), label, modifier.size(size), tint)

/** An icon with a full 48 dp touch area. */
@Composable fun IconBtn(@DrawableRes id: Int, label: String, modifier: Modifier = Modifier, size: Dp = 22.dp, tint: Color = C.ink, badge: Int = 0, enabled: Boolean = true, onClick: () -> Unit) {
    Box(modifier.size(48.dp).clip(CircleShape).clickable(enabled, role = Role.Button, onClick = onClick).alpha(if (enabled) 1f else 0.35f), Alignment.Center) {
        Ico(id, label, size, tint)
        if (badge > 0) Box(Modifier.align(Alignment.TopEnd).padding(top = 6.dp, end = 4.dp).height(17.dp).widthIn(min = 17.dp).background(Color(0xFFD9202A), CircleShape).padding(horizontal = 4.dp), Alignment.Center) { Txt("${min(99, badge)}", T.small.copy(fontSize = 11.sp, lineHeight = 13.sp, fontWeight = FontWeight(600)), Color.White) }
    }
}
/** The one button. [solid] for the main action on a screen, otherwise quiet grey. */
@Composable fun Btn(text: String, modifier: Modifier = Modifier, solid: Boolean = false, bad: Boolean = false, busy: Boolean = false, enabled: Boolean = true, small: Boolean = false, @DrawableRes icon: Int? = null, onClick: () -> Unit) {
    val ink = if (solid) C.onSolid else if (bad) C.bad else C.ink
    Row(modifier.alpha(if (enabled) 1f else 0.4f).heightIn(min = if (small) 40.dp else 48.dp).clip(Round8).background(if (solid) C.solid else C.raise).clickable(enabled && !busy, role = Role.Button, onClick = onClick).padding(horizontal = if (small) 14.dp else 18.dp), Arrangement.Center, Alignment.CenterVertically) {
        if (busy) CircularProgressIndicator(Modifier.size(18.dp), ink, strokeWidth = 2.dp) else {
            if (icon != null) { Ico(icon, null, 18.dp, ink); Spacer(Modifier.width(8.dp)) }
            Txt(text, T.strong.copy(fontSize = if (small) 14.sp else 15.sp), ink, lines = 1)
        }
    }
}
/** A labelled text field. */
@Composable fun Field(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, hint: String = "", secret: Boolean = false, lines: Int = 1, max: Int = 0, type: KeyboardType = KeyboardType.Text, caps: Boolean = false, action: ImeAction = ImeAction.Default, enabled: Boolean = true, onDone: (() -> Unit)? = null) {
    Column(modifier, Arrangement.spacedBy(6.dp)) {
        if (label.isNotEmpty()) Txt(label, T.small.copy(fontWeight = FontWeight(500)), C.soft)
        BasicTextField(value, { v -> onChange(if (max > 0) v.take(max) else v) }, Modifier.fillMaxWidth().semantics { if (label.isEmpty()) contentDescription = hint }, enabled = enabled, singleLine = lines == 1, minLines = lines, maxLines = if (lines == 1) 1 else lines + 4,
            textStyle = T.body.copy(color = C.ink), cursorBrush = SolidColor(C.ink), visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(capitalization = if (caps) KeyboardCapitalization.Sentences else KeyboardCapitalization.None, autoCorrectEnabled = caps, keyboardType = if (secret) KeyboardType.Password else type, imeAction = action),
            keyboardActions = KeyboardActions(onAny = { if (onDone != null) onDone() else defaultKeyboardAction(action) }),
            decorationBox = { inner -> Box(Modifier.background(C.raise, Round8).heightIn(min = 48.dp).padding(horizontal = 14.dp, vertical = 12.dp), Alignment.CenterStart) { if (value.isEmpty() && hint.isNotEmpty()) Txt(hint, T.body, C.mute, lines = 1); inner() } })
    }
}
/** One of a few choices side by side; the picked one is filled. */
@Composable fun Tabs(options: List<Pair<String, String>>, picked: String, modifier: Modifier = Modifier, onPick: (String) -> Unit) =
    Row(modifier, Arrangement.spacedBy(8.dp)) { options.forEach { (id, name) -> Chip(name, id == picked) { onPick(id) } } }
@Composable fun Chip(text: String, on: Boolean = false, onClick: () -> Unit) =
    Box(Modifier.height(40.dp).clip(Round8).background(if (on) C.solid else C.raise).clickable(role = Role.Tab, onClick = onClick).padding(horizontal = 14.dp), Alignment.Center) { Txt(text, T.strong.copy(fontSize = 14.sp), if (on) C.onSolid else C.ink, lines = 1) }

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun Sheet(title: String, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) =
    ModalBottomSheet(onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = C.panel, contentColor = C.ink, shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 20.dp), Arrangement.spacedBy(16.dp)) { if (title.isNotEmpty()) Txt(title, T.section); content() }
    }
/** A tappable line in a sheet or settings list. */
@Composable fun Line(text: String, @DrawableRes icon: Int? = null, sub: String = "", bad: Boolean = false, end: (@Composable () -> Unit)? = null, onClick: () -> Unit) =
    Row(Modifier.fillMaxWidth().clip(Round8).clickable(onClick = onClick).heightIn(min = 52.dp).padding(vertical = 8.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        val ink = if (bad) C.bad else C.ink
        if (icon != null) Ico(icon, null, 21.dp, if (bad) ink else C.soft)
        Column(Modifier.weight(1f)) { Txt(text, T.strong, ink); if (sub.isNotEmpty()) Txt(sub, T.small, C.mute) }
        end?.invoke()
    }
/** Asks before anything that can't be undone. */
@Composable fun Confirm(title: String, text: String, yes: String, onClose: () -> Unit, onYes: () -> Unit) =
    AlertDialog(onClose, { Btn(yes, small = true, bad = true) { onClose(); onYes() } }, dismissButton = { Btn("Cancel", small = true, onClick = onClose) }, title = { Txt(title, T.section) }, text = { Txt(text, T.body, C.soft) }, containerColor = C.panel, shape = Round12)

/** Top of an inner screen: back, title, and up to two actions. */
@Composable fun TopBar(title: String, onBack: () -> Unit, actions: @Composable RowScope.() -> Unit = {}) =
    Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) { IconBtn(R.drawable.i_arrow_left, "Back", onClick = onBack); Txt(title, T.section, modifier = Modifier.weight(1f).padding(start = 4.dp), lines = 1); actions() }
@Composable fun Empty(title: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) =
    Column(modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 56.dp), Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally) { Txt(title, T.section, C.soft, align = TextAlign.Center); action?.invoke() }
@Composable fun Loading(modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().padding(48.dp), Alignment.Center) { CircularProgressIndicator(Modifier.size(26.dp), C.mute, strokeWidth = 2.5.dp) }

/** What a screen loaded from the server: nothing yet, a value, or a reason it failed. */
class Loaded<T>(private val f: suspend () -> T) {
    var data by mutableStateOf<T?>(null)
    var error by mutableStateOf("")
    var busy by mutableStateOf(false)
    suspend fun load() { busy = true; try { data = f(); error = "" } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Something went wrong" } finally { busy = false } }
    fun reload() { Session.scope.launch { load() } }
}
/** Loads now and again whenever a key changes. Old data stays on screen while it reloads. */
@Composable fun <T> rememberLoaded(vararg keys: Any?, f: suspend () -> T): Loaded<T> {
    // Kept with the screen, so going back shows what was there at once instead of a spinner.
    val keep = viewModel<Keep>(); val at = listOf(currentCompositeKeyHash, *keys)
    @Suppress("UNCHECKED_CAST") val l = remember(at) { keep.all.getOrPut(at) { Loaded(f) } as Loaded<T> }
    LaunchedEffect(l) { l.load() }; return l
}
class Keep : ViewModel() { val all = mutableMapOf<List<Any?>, Loaded<*>>() }
/** Shows a spinner, an error with a retry, or the content. */
@Composable fun <T> Show(l: Loaded<T>, content: @Composable (T) -> Unit) { val d = l.data
    when { d != null -> content(d); l.error.isNotEmpty() -> Empty(l.error) { Btn("Try again") { l.reload() } }; else -> Loading() } }

// ---- People and covers ----
@Composable fun Avatar(username: String, avatarId: String?, size: Dp = 40.dp, modifier: Modifier = Modifier) {
    val hue = username.lowercase().fold(7L) { a, c -> (a * 31 + c.code) and 0xFFFFFFFFL }
    Box(modifier.size(size).clip(CircleShape).background(Lines[(hue % Lines.size).toInt()]), Alignment.Center) {
        if (avatarId != null) AsyncImage(assetUrl(avatarId), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Text(username.take(1).uppercase(), color = Color(0xFF141413), fontWeight = FontWeight(600), fontSize = with(LocalDensity.current) { (size * 0.44f).toSp() }, lineHeight = 1.em)
    }
}
/** Keeps lines as close as asked: by default the first and last keep the font's own height. */
private val Tight = TextStyle(lineHeightStyle = androidx.compose.ui.text.style.LineHeightStyle(androidx.compose.ui.text.style.LineHeightStyle.Alignment.Center, androidx.compose.ui.text.style.LineHeightStyle.Trim.None))
private val Sleeves = listOf(0xFFDD9A2B to 0xFF1D1A14, 0xFF3D3170 to 0xFFEADDC4, 0xFF1D5B64 to 0xFFF0D9A8, 0xFFD4502F to 0xFFF5E8D3, 0xFF2A5A3E to 0xFFECD9A0, 0xFF2A4B98 to 0xFFF1E4CF, 0xFFE3A0BA to 0xFF561830, 0xFFD8D2C4 to 0xFF26241F).map { Color(it.first) to Color(it.second) }
/** A song's cover, or a typeset sleeve with its title when it has none. Give it a size: `Modifier.size(56.dp)`. */
@Composable fun Art(p: Post, modifier: Modifier = Modifier) {
    if (p.cover_id != null) { AsyncImage(assetUrl(p.cover_id), null, modifier.background(C.raise), contentScale = ContentScale.Crop); return }
    val (paper, ink) = Sleeves[Math.floorMod(p.hue, Sleeves.size)]
    BoxWithConstraints(modifier.background(paper)) {
        val seed = p.title.sumOf { it.code } % 3
        val lines = remember(p.title) { val out = mutableListOf<String>(); (p.title.replace(Regex("\\s*[(\\[].*?[)\\]]"), "").trim().ifEmpty { p.title }).split(Regex("\\s+")).forEach { w -> val l = out.lastOrNull(); if (l != null && (l.length + w.length < 7 || out.size == 4)) out[out.size - 1] = "$l $w" else out.add(w) }; out }
        val wide = lines.maxOf { l -> l.sumOf { c -> if (c in "MWmw@—") 1.7 else if (c in " iljtfrI.,'!|") 0.65 else 1.05 } }
        val px = maxWidth / 100; val size = minOf(50.0, 88 / (wide * 0.45), 76.0 / lines.size / 0.86).toFloat()
        val sp = with(LocalDensity.current) { (px * size).toSp() }
        Box(Modifier.fillMaxSize().rotate(if (seed == 2) -90f else 0f)) {
            Text(lines.joinToString("\n"), Modifier.align(if (seed == 1) Alignment.BottomStart else Alignment.TopStart).padding(horizontal = px * 6, vertical = px * 5), color = ink, fontFamily = Narrowest, fontWeight = FontWeight(650), fontSize = sp, lineHeight = sp * 0.86f, letterSpacing = (-0.02).em, maxLines = lines.size, softWrap = false, style = Tight)
            if (px * 4.6f > 5.dp) { val tiny = with(LocalDensity.current) { (px * 4.6f).toSp() }; Text(p.display_name, Modifier.align(if (seed == 2) Alignment.BottomEnd else if (seed == 1) Alignment.TopStart else Alignment.BottomStart).padding(px * 6), color = ink, fontWeight = FontWeight(500), fontSize = tiny, lineHeight = tiny * 1.2f, maxLines = 1) }
        }
    }
}
private val tints = mutableMapOf<String, Color>()
/** Each song's own colour: the strongest one in its cover, or its track colour when it has none. */
@Composable fun tintOf(p: Post?): Color {
    val own = if (p == null) C.mute else Lines[Math.floorMod(p.hue, Lines.size)]
    val id = p?.cover_id ?: return own
    val ctx = LocalContext.current
    val c by produceState(tints[id] ?: C.mute, id) {
        if (id in tints) { value = tints[id]!!; return@produceState }
        val r = ctx.imageLoader.execute(ImageRequest.Builder(ctx).data(assetUrl(id)).size(96).allowHardware(false).build()) as? SuccessResult ?: return@produceState
        value = withContext(Dispatchers.Default) { strongest((r.drawable as android.graphics.drawable.BitmapDrawable).bitmap) }.also { tints[id] = it }
    }
    return c
}
private fun strongest(src: Bitmap): Color {
    val n = 24; val b = Bitmap.createScaledBitmap(src, n, n, true); val px = IntArray(n * n); b.getPixels(px, 0, n, 0, 0, n, n)
    val w = FloatArray(24); val x = FloatArray(24); val y = FloatArray(24); val s = FloatArray(24); val hsv = FloatArray(3); var all = 0f
    for (p in px) { android.graphics.Color.colorToHSV(p, hsv); val d = hsv[1] * hsv[2]; if (d < 0.04f || hsv[2] < 0.12f) continue
        val a = Math.toRadians(hsv[0].toDouble()).toFloat(); val i = (hsv[0] / 15).toInt() % 24; w[i] += d; x[i] += cos(a) * d; y[i] += sin(a) * d; s[i] += hsv[1] * d; all += d }
    if (all < 12f) return Color.hsl(45f, 0.05f, 0.68f)
    val i = w.indices.maxBy { w[it] }
    return Color.hsl(((Math.toDegrees(atan2(y[i], x[i]).toDouble()) + 360) % 360).toFloat(), (s[i] / w[i]).coerceIn(0.22f, 0.85f), 0.66f)
}

/** The song's waveform. Fills with its colour as it plays; tap or drag to jump. */
@Composable fun Wave(p: Post, modifier: Modifier = Modifier, queue: List<Post> = listOf(p), marks: List<Double> = emptyList()) {
    val on = Player.post?.id == p.id; val tint = tintOf(p); val rest = C.mute.copy(alpha = 0.6f); val dot = C.ink
    var drag by remember { mutableStateOf<Float?>(null) }
    val done = drag ?: if (on && p.duration > 0) (Player.time / p.duration).toFloat() else 0f
    val seek = { f: Float -> Player.play(p, queue, (f * p.duration).coerceIn(0.01, max(0.01, p.duration - 0.2))) }
    Canvas(modifier.semantics { contentDescription = "Position in ${p.title}" }
        .pointerInput(p.id, queue) { detectTapGestures { seek((it.x / size.width).coerceIn(0f, 1f)) } }
        .pointerInput(p.id, queue) { detectHorizontalDragGestures({ drag = (it.x / size.width).coerceIn(0f, 1f) }, { drag?.let(seek); drag = null }, { drag = null }) { c, _ -> c.consume(); drag = (c.position.x / size.width).coerceIn(0f, 1f) } }) {
        val k = p.peaks.size; if (k < 2) return@Canvas
        val sorted = p.peaks.sorted(); val low = sorted[(k * 0.15f).toInt()] * 0.7f; val top = sorted.last().let { if (it <= 0f) 1f else it }; val mid = size.height * 0.52f
        val n = (size.width / 3).toInt().coerceAtLeast(2); val tall = FloatArray(n + 1) { i -> val at = i / n.toFloat() * (k - 1); val a = at.toInt(); val raw = p.peaks[a] + ((p.peaks.getOrElse(a + 1) { p.peaks[a] }) - p.peaks[a]) * (at - a); max(2f, (0.06f + max(0f, (raw - low) / (top - low).let { if (it == 0f) 1f else it }) * 0.94f) * size.height) }
        val path = Path().apply { tall.forEachIndexed { i, v -> val px = i / n.toFloat() * size.width; if (i == 0) moveTo(px, mid - v * 0.52f) else lineTo(px, mid - v * 0.52f) }; for (i in n downTo 0) lineTo(i / n.toFloat() * size.width, mid + tall[i] * 0.46f); close() }
        val cut = size.width * done
        if (cut > 0) clipRect(right = cut) { drawPath(path, tint) }
        clipRect(left = cut) { drawPath(path, rest) }
        marks.forEach { if (p.duration > 0) drawCircle(dot, 3.dp.toPx(), Offset((it / p.duration).toFloat() * size.width, size.height - 3.dp.toPx())) }
    }
}
@Composable fun PlayBtn(p: Post, queue: List<Post> = listOf(p), size: Dp = 48.dp) {
    val on = Player.post?.id == p.id && Player.playing
    Box(Modifier.size(size).clip(CircleShape).background(C.solid).clickable(role = Role.Button) { Player.toggle(p, queue) }, Alignment.Center) { Ico(if (on) R.drawable.i_pause_fill else R.drawable.i_play_fill, if (on) "Pause ${p.title}" else "Play ${p.title}", size * 0.42f, C.onSolid) }
}
/** One song in a list. Tapping it plays; the menu holds everything else. */
@Composable fun SongRow(p: Post, queue: List<Post>, modifier: Modifier = Modifier, sub: String? = null, onGone: () -> Unit = {}) {
    val on = Player.post?.id == p.id
    var menu by remember { mutableStateOf(false) }
    Row(modifier.fillMaxWidth().clickable { Player.toggle(p, queue) }.padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Box(Modifier.size(54.dp).clip(RoundedCornerShape(6.dp)), Alignment.Center) { Art(p, Modifier.fillMaxSize()); if (on) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.5f)), Alignment.Center) { Ico(if (Player.playing) R.drawable.i_pause_fill else R.drawable.i_play_fill, null, 20.dp, Color.White) } }
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Txt(p.title, T.strong, if (on) tintOf(p) else C.ink, lines = 1)
            Txt(sub ?: listOfNotNull(p.display_name, p.parentTitle?.let { "Remix of $it" }, p.group_name, when (p.visibility) { "private" -> "Only you"; "unlisted" -> "Link only"; else -> null }).joinToString(" · "), T.small, C.mute, lines = 1)
        }
        Txt(clock(p.duration), T.mono, C.mute)
        IconBtn(R.drawable.i_ellipsis_vertical, "More for ${p.title}", tint = C.mute, size = 20.dp) { menu = true }
    }
    if (menu) SongMenu(p, { menu = false }, onGone)
}
@Composable fun Section(title: String, modifier: Modifier = Modifier, end: (@Composable () -> Unit)? = null) =
    Row(modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 24.dp, bottom = 8.dp).heightIn(min = 32.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) { Txt(title, T.section); end?.invoke() }
@Composable fun PersonRow(p: Person, modifier: Modifier = Modifier, sub: String = "@${p.username}", onOpen: () -> Unit, end: (@Composable () -> Unit)? = null) =
    Row(modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Avatar(p.username, p.avatar_id, 46.dp); Column(Modifier.weight(1f)) { Txt(p.display_name, T.strong, lines = 1); Txt(sub, T.small, C.mute, lines = 1) }; end?.invoke() }
@Composable fun Toasts(modifier: Modifier) = Column(modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
    Session.toasts.toList().forEach { t -> key(t.id) { Box(Modifier.clip(RoundedCornerShape(10.dp)).background(if (t.bad) Color(0xFFC4161F) else Color(0xFFEEECE7)).padding(horizontal = 16.dp, vertical = 11.dp)) { Txt(t.text, T.strong.copy(fontSize = 14.sp), if (t.bad) Color.White else Color(0xFF141413)) } } } }
