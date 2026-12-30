package com.remixloft.app

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

/** Shares a link through Android's own share sheet. */
@Composable fun rememberShare(): (title: String, url: String) -> Unit { val ctx = LocalContext.current
    return { title, url -> ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, url), null)) } }

/** Likes the way every screen shows them: changes at once, and goes back if the server says no. */
class Like(p: Post) { var on by mutableStateOf(p.liked); var n by mutableIntStateOf(p.likes) }
@Composable fun rememberLike(p: Post) = remember(p.id, p.liked, p.likes) { Like(p) }
fun Like.toggle(p: Post) { if (!signedIn()) return
    val was = on to n; on = !on; n += if (on) 1 else -1
    attempt { try { val r = send<LikeBox>("/posts/${p.id}/like"); on = r.liked; n = r.likes; Player.update(p.copy(liked = r.liked, likes = r.likes)) } catch (e: Exception) { on = was.first; n = was.second; throw e } } }

/** Everything you can do with a song. */
@Composable fun SongMenu(p: Post, onClose: () -> Unit, onGone: () -> Unit = {}) {
    val go = LocalGo.current; val share = rememberShare(); val me = Session.me; val mine = me?.id == p.user_id; val like = rememberLike(p)
    var edit by remember { mutableStateOf(false) }; var report by remember { mutableStateOf(false) }; var delete by remember { mutableStateOf(false) }
    when {
        edit -> EditSong(p, onClose, onGone)
        report -> ReportSheet("post", p.id, onClose)
        delete -> Confirm("Delete \"${p.title}\"?", "This can't be undone.", "Delete", onClose) { attempt { act("/posts/${p.id}", method = "DELETE"); if (Player.post?.id == p.id) Player.stop(); toast("Deleted"); onGone() } }
        else -> Sheet("", onClose) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) { Art(p, Modifier.size(52.dp).clip(RoundedCornerShape(6.dp))); Column(Modifier.weight(1f)) { Txt(p.title, T.strong, lines = 1); Txt(p.display_name, T.small, C.mute, lines = 1) } }
            Column {
                Line(if (like.on) "Unlike" else "Like", if (like.on) R.drawable.i_heart_fill else R.drawable.i_heart) { like.toggle(p); onClose() }
                if (p.forkable) Line("Remix in the studio", R.drawable.i_shuffle) { onClose(); if (signedIn()) go("studio/remix/${p.id}") }
                Line("View song", R.drawable.i_music) { onClose(); Player.open = false; go("track/${p.id}") }
                Line("Go to ${p.display_name}", R.drawable.i_user) { onClose(); Player.open = false; go("user/${p.username}") }
                if (p.visibility != "private") Line("Share", R.drawable.i_share_2) { onClose(); share(p.title, "$SITE/track/${p.id}") }
                if (mine) Line("Edit", R.drawable.i_pencil) { edit = true }
                if (!mine) Line("Report", R.drawable.i_flag) { if (signedIn()) report = true else onClose() }
                if (mine || me?.admin == true) Line("Delete song", R.drawable.i_trash_2, bad = true) { delete = true }
            }
        }
    }
}

@Composable fun EditSong(p: Post, onClose: () -> Unit, onSaved: () -> Unit) {
    var title by remember { mutableStateOf(p.title) }; var body by remember { mutableStateOf(p.body) }; var genre by remember { mutableStateOf(p.genre) }; var who by remember { mutableStateOf(p.visibility) }
    var cover by remember { mutableStateOf<Uri?>(null) }; var busy by remember { mutableStateOf(false) }; var genres by remember { mutableStateOf(false) }
    val ctx = LocalContext.current; val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { if (it != null) cover = it }
    if (genres) Choose("Genre", listOf("" to "None") + Genres.map { it to it }, genre, { genres = false }) { genre = it }
    Sheet("Edit song", onClose) {
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            val art = Modifier.size(72.dp).clip(RoundedCornerShape(6.dp)); if (cover != null) coil.compose.AsyncImage(cover, null, art, contentScale = androidx.compose.ui.layout.ContentScale.Crop) else Art(p, art)
            Btn("Change cover", small = true) { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
        }
        Field("Title", title, { title = it }, max = 100, caps = true)
        Field("Description or lyrics", body, { body = it }, lines = 3, max = 4000, caps = true)
        Line("Genre", sub = genre.ifEmpty { "None" }, end = { Ico(R.drawable.i_chevron_right, null, 18.dp, C.mute) }) { genres = true }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { Txt("Who can hear it", T.small, C.soft); Tabs(listOf("public" to "Everyone", "unlisted" to "With the link", "private" to "Only me"), who) { who = it } }
        Btn("Save", Modifier.fillMaxWidth(), solid = true, busy = busy, enabled = title.isNotBlank()) { busy = true
            attempt({ busy = false }) { val id = cover?.let { upload(shrink(ctx, it, 800), "image/jpeg") }
                act("/posts/${p.id}", *listOfNotNull("title" to title, "body" to body, "genre" to genre, "visibility" to who, id?.let { "cover_id" to it }).toTypedArray(), method = "PATCH"); toast("Saved"); onClose(); onSaved() } }
    }
}
/** Pick one from a list. */
@Composable fun Choose(title: String, options: List<Pair<String, String>>, picked: String, onClose: () -> Unit, onPick: (String) -> Unit) =
    Sheet(title, onClose) { Column { options.forEach { (id, name) -> Line(name, end = { if (id == picked) Ico(R.drawable.i_check, "Selected", 20.dp, C.lit) }) { onPick(id); onClose() } } } }

/** The small player above the bottom bar. Tap to open it full screen. */
@Composable fun MiniPlayer(modifier: Modifier = Modifier) {
    val p = Player.post ?: return; val tint = tintOf(p); val done = if (p.duration > 0) (Player.time / p.duration).toFloat().coerceIn(0f, 1f) else 0f
    Column(modifier.fillMaxWidth().padding(horizontal = 8.dp).clip(Round8).background(lerp(C.panel, tint, 0.2f)).clickable { Player.open = true }) {
        Row(Modifier.height(58.dp).padding(start = 8.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            Art(p, Modifier.size(42.dp).clip(RoundedCornerShape(5.dp)))
            Column(Modifier.weight(1f)) { Txt(p.title, T.strong.copy(fontSize = T.body.fontSize * 0.95f), lines = 1); Txt(p.display_name, T.small, C.soft, lines = 1) }
            IconBtn(if (Player.playing) R.drawable.i_pause_fill else R.drawable.i_play_fill, if (Player.playing) "Pause" else "Play") { Player.toggle(p, Player.queue) }
            if (Player.hasNext) IconBtn(R.drawable.i_skip_forward_fill, "Next", size = 19.dp) { Player.next() } else IconBtn(R.drawable.i_x, "Close player", size = 19.dp) { Player.stop() }
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = 8.dp).height(2.dp).background(C.ink.copy(alpha = 0.16f))) { Box(Modifier.fillMaxWidth(done).fillMaxHeight().background(C.ink)) }
    }
}
@Composable fun NowPlaying() {
    val p = Player.post ?: return; val go = LocalGo.current; val share = rememberShare(); val tint = tintOf(p); val like = rememberLike(p); var menu by remember { mutableStateOf(false) }
    BackHandler { Player.open = false }
    Column(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(lerp(C.ground, tint, 0.42f), lerp(C.ground, tint, 0.1f)))).clickable(enabled = false) {}.systemBarsPadding().padding(horizontal = 24.dp)) {
        Row(Modifier.fillMaxWidth().height(56.dp).pointerInput(Unit) { detectVerticalDragGestures { _, d -> if (d > 12) Player.open = false } }, Arrangement.SpaceBetween, Alignment.CenterVertically) { IconBtn(R.drawable.i_chevron_down, "Close", Modifier.offset(x = (-12).dp), 26.dp) { Player.open = false }; Txt(p.group_name ?: p.genre, T.strong, C.soft, lines = 1); IconBtn(R.drawable.i_ellipsis, "More", Modifier.offset(x = 12.dp)) { menu = true } }
        Box(Modifier.weight(1f).fillMaxWidth().padding(vertical = 16.dp).pointerInput(Unit) { detectVerticalDragGestures { _, d -> if (d > 12) Player.open = false } }, Alignment.Center) { Art(p, Modifier.aspectRatio(1f).clip(Round8)) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Txt(p.title, T.title.copy(fontSize = T.section.fontSize * 1.2f), lines = 2); Txt(p.display_name, T.body, C.soft, Modifier.clickable { Player.open = false; go("user/${p.username}") }.padding(vertical = 4.dp), 1) }
            IconBtn(if (like.on) R.drawable.i_heart_fill else R.drawable.i_heart, if (like.on) "Unlike" else "Like", Modifier.offset(x = 12.dp), 26.dp, if (like.on) C.liked else C.ink) { like.toggle(p) }
        }
        Wave(p, Modifier.fillMaxWidth().padding(top = 16.dp).height(64.dp), Player.queue)
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), Arrangement.SpaceBetween) { Txt(clock(Player.time), T.mono, C.soft); Txt(clock(p.duration), T.mono, C.soft) }
        Row(Modifier.fillMaxWidth().padding(vertical = 14.dp), Arrangement.SpaceEvenly, Alignment.CenterVertically) {
            IconBtn(R.drawable.i_skip_back_fill, "Previous", size = 28.dp) { Player.previous() }; PlayBtn(p, Player.queue, 68.dp); IconBtn(R.drawable.i_skip_forward_fill, "Next", size = 28.dp, enabled = Player.hasNext) { Player.next() }
        }
        Row(Modifier.fillMaxWidth().padding(bottom = 16.dp), Arrangement.spacedBy(8.dp)) {
            val each = Modifier.weight(1f)
            if (p.forkable) Btn("Remix", each, small = true, icon = R.drawable.i_shuffle) { if (signedIn()) { Player.open = false; go("studio/remix/${p.id}") } }
            Btn("Comments", each, small = true, icon = R.drawable.i_message_circle) { Player.open = false; go("track/${p.id}") }
            if (p.visibility != "private") Btn("Share", each, small = true, icon = R.drawable.i_share_2) { share(p.title, "$SITE/track/${p.id}") }
        }
    }
    if (menu) SongMenu(p, { menu = false })
}
