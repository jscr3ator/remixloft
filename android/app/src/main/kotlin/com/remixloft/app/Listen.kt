package com.remixloft.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

// ---- Replies from the server ----

@Serializable private data class PostPage(val posts: List<Post> = emptyList(), val next: Int? = null)

@Serializable private data class FollowPage(val people: List<Person> = emptyList(), val next: Int? = null)

@Serializable private data class SearchGroup(val slug: String = "", val name: String = "", val about: String = "", val kind: String = "community")

@Serializable private data class SearchBox(
    val posts: List<Post> = emptyList(), val next: Int? = null,
    val users: List<Person> = emptyList(), val groups: List<SearchGroup> = emptyList(),
)

@Serializable private data class Artist(
    val bio: String = "", val followers: Int = 0,
    @Serializable(Flag::class) val followed: Boolean = false,
)

@Serializable private data class TrackBox(
    val post: Post, val comments: List<Comment> = emptyList(), val remixes: List<Post> = emptyList(),
    val artist: Artist? = null, val theirs: List<Post> = emptyList(), val near: List<Post> = emptyList(),
)

@Serializable private data class AlbumInfo(
    val id: String = "", val title: String = "", val about: String = "",
    val user_id: String = "", val username: String = "", val display_name: String = "",
)

@Serializable private data class AlbumBox(
    val album: AlbumInfo = AlbumInfo(), val posts: List<Post> = emptyList(), val next: Int? = null,
)

@Serializable private data class ProfileUser(
    val id: String = "", val username: String = "", val display_name: String = "", val avatar_id: String? = null,
    val bio: String = "", val tip_url: String = "",
    val followers: Int = 0, val following: Int = 0,
    @Serializable(Flag::class) val followed: Boolean = false,
    @Serializable(Flag::class) val blocked: Boolean = false,
    val plays: Int = 0,
)

@Serializable private data class AlbumItem(val id: String = "", val title: String = "", val about: String = "", val tracks: Int = 0)

@Serializable private data class ProfileGroup(val slug: String = "", val name: String = "", val kind: String = "")

@Serializable private data class ProfileBox(
    val user: ProfileUser = ProfileUser(), val posts: List<Post> = emptyList(), val next: Int? = null,
    val albums: List<AlbumItem> = emptyList(), val groups: List<ProfileGroup> = emptyList(),
)

// ---- Shared helpers in this file ----

/** Bumped after a follow, block or album change so open pages reload their counts and lists. */
private var socialTick by mutableIntStateOf(0)

@Composable private fun SmallBtn(text: String, modifier: Modifier = Modifier, solid: Boolean = false, busy: Boolean = false, enabled: Boolean = true, @DrawableRes icon: Int? = null, onClick: () -> Unit) =
    Btn(text, modifier.heightIn(min = 44.dp), solid = solid, busy = busy, enabled = enabled, small = true, icon = icon, onClick = onClick)

/** A list that comes in pages: reloads keep what was showing, and failures keep the old rows with a message. */
private class Paged<T>(private val idOf: (T) -> String, private val fetch: suspend (Int) -> Pair<List<T>, Int?>) {
    var items by mutableStateOf<List<T>?>(null); private set
    var next by mutableStateOf<Int?>(null); private set
    var error by mutableStateOf(""); private set
    var loading by mutableStateOf(false); private set
    var moreBusy by mutableStateOf(false); private set

    private fun join(a: List<T>, b: List<T>): List<T> {
        val seen = a.mapTo(HashSet()) { idOf(it) }
        return a + b.filter { seen.add(idOf(it)) }
    }

    suspend fun load() {
        loading = true
        try {
            val want = items?.size ?: 0
            var (list, n) = fetch(0)
            var guard = 0
            while (n != null && list.size < want && guard++ < 200) {
                val r = fetch(n)
                list = join(list, r.first)
                n = r.second
            }
            items = list
            next = n
            error = ""
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) {
            val msg = (e as? ApiError)?.message ?: e.message ?: "Something went wrong. Try again."
            if (items == null) error = msg else toast(msg, true)
        } finally { loading = false }
    }

    fun reload() { Session.scope.launch { load() } }

    fun more() {
        val at = next ?: return
        if (moreBusy) return
        moreBusy = true
        attempt({ moreBusy = false }) {
            val r = fetch(at)
            items = join(items ?: emptyList(), r.first)
            next = r.second
        }
    }
}

@Composable private fun <T> rememberPaged(vararg keys: Any?, idOf: (T) -> String, fetch: suspend (Int) -> Pair<List<T>, Int?>): Paged<T> {
    val p = remember(*keys) { Paged(idOf, fetch) }
    LaunchedEffect(p) { p.load() }
    return p
}

@Composable private fun MoreButton(paged: Paged<*>) {
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), Alignment.Center) {
        SmallBtn("Show more", busy = paged.moreBusy) { paged.more() }
    }
}

@Composable private fun ErrorRow(error: String, retry: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Txt(error, T.small, C.mute, Modifier.weight(1f), lines = 2)
        SmallBtn("Try again", onClick = retry)
    }
}

private fun openUrl(ctx: Context, url: String) {
    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }.onFailure { toast("Couldn't open that link", true) }
}

private suspend fun loadAllUserPosts(name: String): List<Post> {
    var offset = 0
    var out = emptyList<Post>()
    var guard = 0
    while (guard++ < 200) {
        val r = get<ProfileBox>("/users/${Uri.encode(name)}?offset=$offset")
        out = out + r.posts.filter { p -> out.none { it.id == p.id } }
        val n = r.next ?: break
        offset = n
    }
    return out
}

// ---- Home ----

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun HomeScreen() {
    val go = LocalGo.current
    val me = Session.me
    var tab by remember { mutableStateOf("fresh") }
    val curTab = if (me == null && (tab == "following" || tab == "liked")) "fresh" else tab
    val tabs = remember(me) { listOf("fresh" to "New", "trending" to "Trending") + if (me != null) listOf("following" to "Following", "liked" to "Liked") else emptyList() }
    var genre by remember { mutableStateOf("") }
    var pickGenre by remember { mutableStateOf(false) }
    val byGenre = curTab == "trending" || curTab == "fresh"
    var refresh by remember { mutableIntStateOf(0) }
    var refreshing by remember { mutableStateOf(false) }
    var followBusy by remember { mutableStateOf("") }

    val trend = rememberLoaded(refresh) { get<PostPage>("/feed?tab=trending&offset=0") }
    val feedPath = "/feed?tab=$curTab" + if (byGenre && genre.isNotEmpty()) "&genre=${Uri.encode(genre)}" else ""
    val feed = rememberPaged("feed", curTab, if (byGenre) genre else "", me?.id, refresh, idOf = { it.id }) { offset ->
        get<PostPage>("$feedPath&offset=$offset").let { it.posts to it.next }
    }

    LaunchedEffect(refreshing, trend.busy, feed.loading) {
        if (refreshing && !trend.busy && !feed.loading) refreshing = false
    }

    if (pickGenre) Choose("Genre", listOf("" to "All genres") + Genres.map { it to it }, if (byGenre) genre else "", { pickGenre = false }) { genre = it }

    PullToRefreshBox(isRefreshing = refreshing, onRefresh = { if (!refreshing) { refreshing = true; refresh++ } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item(key = "top") { HomeTop(go) }

            val top = trend.data?.posts?.take(6).orEmpty()
            if (top.isNotEmpty()) {
                item(key = "trend-h") { Section("Trending") }
                item(key = "trend-row") { TrendingRow(top, go) }
            } else if (trend.error.isNotEmpty()) {
                item(key = "trend-h") { Section("Trending") }
                item(key = "trend-err") { ErrorRow(trend.error) { trend.reload() } }
            }

            item(key = "browse") {
                Column(Modifier.padding(horizontal = 16.dp).padding(top = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Tabs(tabs, curTab) { tab = it }
                    if (byGenre) SmallBtn(genre.ifEmpty { "All genres" }, icon = R.drawable.i_chevron_down) { pickGenre = true }
                }
            }

            val posts = feed.items
            if (posts != null) {
                if (posts.isEmpty()) {
                    item(key = "feed-empty") {
                        val msg = when {
                            curTab == "following" -> "You're not following anyone yet"
                            curTab == "liked" -> "No likes yet"
                            byGenre && genre.isNotEmpty() -> "No $genre yet"
                            else -> "No songs yet"
                        }
                        Empty(msg) {
                            if (byGenre) SmallBtn("Make the first one", solid = true) { go("studio/new") }
                            else SmallBtn("See trending") { tab = "trending" }
                        }
                    }
                } else {
                    items(posts, key = { "post-" + it.id }) { p -> SongRow(p, feed.items ?: listOf(p), onGone = { feed.reload() }) }
                    if (feed.next != null) item(key = "feed-more") { MoreButton(feed) }
                }
            } else if (feed.error.isNotEmpty()) {
                item(key = "feed-err") { Empty(feed.error) { Btn("Try again") { feed.reload() } } }
            } else {
                item(key = "feed-load") { Loading() }
            }
        }
    }
}

@Composable private fun HomeTop(go: (String) -> Unit) {
    val me = Session.me
    var menu by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        val ink = C.ink
        Canvas(Modifier.size(width = 24.dp, height = 20.dp)) {
            drawRect(ink, Offset(0f, 0f), Size(14f / 24f * size.width, 5f / 20f * size.height))
            drawRect(ink, Offset(6f / 24f * size.width, 7.5f / 20f * size.height), Size(18f / 24f * size.width, 5f / 20f * size.height))
            drawRect(ink, Offset(3f / 24f * size.width, 15f / 20f * size.height), Size(10f / 24f * size.width, 5f / 20f * size.height))
        }
        Spacer(Modifier.width(8.dp))
        Txt("Remixloft", T.section, modifier = Modifier.weight(1f), lines = 1)
        if (me != null) {
            IconBtn(R.drawable.i_message_circle, "Messages", badge = me.unread_messages) { go("messages") }
            IconBtn(R.drawable.i_bell, "Notifications", badge = me.unread) { go("notifications") }
            Box(Modifier.size(48.dp).clip(CircleShape).clickable(role = Role.Button) { menu = true }, Alignment.Center) {
                Avatar(me.username, me.avatar_id, 32.dp)
            }
        } else {
            SmallBtn("Sign in", solid = true) { Session.askAuth = true }
            Spacer(Modifier.width(12.dp))
        }
    }
    if (menu && me != null) Sheet("", { menu = false }) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Avatar(me.username, me.avatar_id, 44.dp)
            Column(Modifier.weight(1f)) {
                Txt(me.display_name, T.strong, lines = 1)
                Txt("@${me.username}", T.small, C.mute, lines = 1)
            }
        }
        Column {
            Line("Your profile", R.drawable.i_user) { menu = false; go("user/${Uri.encode(me.username)}") }
            Line("Messages", R.drawable.i_mail) { menu = false; go("messages") }
            Line("Tools", R.drawable.i_wrench) { menu = false; go("tools") }
            Line("Settings", R.drawable.i_settings) { menu = false; go("settings") }
            Line("Support", R.drawable.i_circle_help) { menu = false; go("support") }
            if (me.admin) Line("Moderation", R.drawable.i_shield) { menu = false; go("admin") }
        }
    }
}

@Composable private fun TrendingRow(posts: List<Post>, go: (String) -> Unit) {
    LazyRow(Modifier.fillMaxWidth(), contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        items(posts, key = { it.id }) { p ->
            Column(Modifier.width(150.dp)) {
                Box(Modifier.size(150.dp)) {
                    Art(p, Modifier.fillMaxSize().clip(RoundedCornerShape(6.dp)).clickable { go("track/${Uri.encode(p.id)}") })
                    Box(Modifier.align(Alignment.BottomEnd).padding(8.dp)) { PlayBtn(p, posts, 44.dp) }
                }
                Spacer(Modifier.height(4.dp))
                Column(Modifier.fillMaxWidth().heightIn(min = 44.dp).clickable { go("track/${Uri.encode(p.id)}") }) {
                    Txt(p.title, T.strong, lines = 1)
                    Txt(p.display_name, T.small, C.mute, lines = 1)
                }
            }
        }
    }
}

// ---- Search ----

@Composable fun SearchScreen() {
    var query by remember { mutableStateOf("") }
    var term by remember { mutableStateOf("") }
    var pickedGenre by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(query) {
        val t = query.trim()
        if (t.isEmpty()) { term = ""; return@LaunchedEffect }
        if (t == term) return@LaunchedEffect
        delay(300)
        term = t
    }

    Column(Modifier.fillMaxSize()) {
        val g = pickedGenre
        if (g != null) {
            TopBar(g, onBack = { pickedGenre = null })
            GenreFeed(g)
        } else {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Field("", query, { query = it }, Modifier.weight(1f), hint = "Tracks, people, groups", action = ImeAction.Search)
                if (query.isNotEmpty()) IconBtn(R.drawable.i_x, "Clear search") { query = ""; term = "" }
            }
            if (term.isEmpty()) BrowseGenres { pickedGenre = it }
            else key(term) { SearchResults(term) }
        }
    }
}

@Composable private fun BrowseGenres(onPick: (String) -> Unit) {
    LazyVerticalGrid(GridCells.Fixed(2), Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 24.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        itemsIndexed(Genres, key = { _, name -> name }) { _, name ->
            Box(Modifier.fillMaxWidth().height(60.dp).clip(Round8).background(C.panel).clickable { onPick(name) }.padding(horizontal = 14.dp), Alignment.CenterStart) { Txt(name, T.strong) }
        }
    }
}

@Composable private fun GenreFeed(genre: String) {
    val paged = rememberPaged("genre", genre, idOf = { it.id }) { offset ->
        get<PostPage>("/feed?tab=trending&genre=${Uri.encode(genre)}&offset=$offset").let { it.posts to it.next }
    }
    val posts = paged.items
    when {
        posts != null -> if (posts.isEmpty()) Empty("No $genre yet") else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            items(posts, key = { it.id }) { p -> SongRow(p, paged.items ?: listOf(p), onGone = { paged.reload() }) }
            if (paged.next != null) item(key = "more") { MoreButton(paged) }
        }
        paged.error.isNotEmpty() -> Empty(paged.error) { Btn("Try again") { paged.reload() } }
        else -> Loading()
    }
}

@Composable private fun SearchResults(term: String) {
    val go = LocalGo.current
    var users by remember(term) { mutableStateOf<List<Person>>(emptyList()) }
    var groups by remember(term) { mutableStateOf<List<SearchGroup>>(emptyList()) }
    val paged = rememberPaged("search", term, idOf = { it.id }) { offset ->
        val r = get<SearchBox>("/search?q=${Uri.encode(term)}&offset=$offset")
        if (offset == 0) { users = r.users; groups = r.groups }
        r.posts to r.next
    }
    val posts = paged.items
    when {
        posts != null -> {
            if (posts.isEmpty() && users.isEmpty() && groups.isEmpty()) Empty("No results for \"$term\"")
            else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                if (posts.isNotEmpty()) {
                    item(key = "h-songs") { Section("Songs") }
                    items(posts, key = { "s-" + it.id }) { p -> SongRow(p, paged.items ?: listOf(p), onGone = { paged.reload() }) }
                    if (paged.next != null) item(key = "m-songs") { MoreButton(paged) }
                }
                if (users.isNotEmpty()) {
                    item(key = "h-people") { Section("People") }
                    items(users, key = { "p-" + it.id }) { u -> PersonRow(u, onOpen = { go("user/${Uri.encode(u.username)}") }) }
                }
                if (groups.isNotEmpty()) {
                    item(key = "h-groups") { Section("Groups") }
                    items(groups, key = { "g-" + it.slug }) { g -> GroupLine(g) { go("group/${Uri.encode(g.slug)}") } }
                }
            }
        }
        paged.error.isNotEmpty() -> Empty(paged.error) { Btn("Try again") { paged.reload() } }
        else -> Loading()
    }
}

@Composable private fun GroupLine(g: SearchGroup, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Box(Modifier.size(44.dp).clip(Round8).background(C.raise), Alignment.Center) { Ico(R.drawable.i_users, null, 22.dp, C.soft) }
        Column(Modifier.weight(1f)) {
            Txt(g.name, T.strong, lines = 1)
            val sub = (if (g.kind == "band") "Band" else "Community") + if (g.about.isNotBlank()) " · ${g.about}" else ""
            Txt(sub, T.small, C.mute, lines = 1)
        }
    }
}

// ---- Track ----

@Composable fun TrackScreen(id: String, onBack: () -> Unit) {
    val l = rememberLoaded(id) { get<TrackBox>("/posts/${Uri.encode(id)}") }
    Column(Modifier.fillMaxSize()) {
        TopBar("", onBack)
        Box(Modifier.weight(1f)) {
            Show(l) { data -> TrackBody(id, data, onBack) { l.reload() } }
        }
    }
}

@Composable private fun NowClock(p: Post) {
    val now = if (Player.post?.id == p.id) Player.time else 0.0
    Txt(clock(now), T.mono, C.mute)
}

@Composable private fun TrackPin(id: String, timed: Boolean, onToggle: () -> Unit) {
    if (Player.post?.id != id) return
    val at = Player.time
    if (at <= 0.0) return
    Row(Modifier.heightIn(min = 44.dp).clip(Round8).clickable(role = Role.Checkbox, onClick = onToggle), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.size(20.dp).clip(RoundedCornerShape(4.dp)).background(if (timed) C.solid else C.raise), Alignment.Center) {
            if (timed) Ico(R.drawable.i_check, null, 16.dp, C.onSolid)
        }
        Txt("Pin to ${clock(at)}", T.small, C.soft)
    }
}

@Composable private fun TrackBody(id: String, data: TrackBox, onBack: () -> Unit, reload: () -> Unit) {
    val go = LocalGo.current
    val share = rememberShare()
    val me = Session.me
    val p = data.post
    val mine = me?.id == p.user_id
    val like = rememberLike(p)
    val artist = data.artist ?: Artist()
    val queue = remember(p.id, data.remixes, data.theirs, data.near) { (listOf(p) + data.remixes + data.theirs + data.near).distinctBy { it.id } }
    val marks = remember(data.comments) { data.comments.mapNotNull { it.at_sec } }

    var menu by remember { mutableStateOf(false) }
    var edit by remember { mutableStateOf(false) }
    var reportPost by remember { mutableStateOf(false) }
    var deleteSong by remember { mutableStateOf(false) }
    var followBusy by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf("") }
    var timed by remember { mutableStateOf(true) }
    var sending by remember { mutableStateOf(false) }
    var commentMenu by remember { mutableStateOf<Comment?>(null) }
    var deleteComment by remember { mutableStateOf<Comment?>(null) }
    var reportComment by remember { mutableStateOf("") }

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item(key = "cover") {
            Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 4.dp), Alignment.Center) {
                Art(p, Modifier.widthIn(max = 420.dp).fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(6.dp)))
            }
        }
        item(key = "title") { Txt(p.title, T.title, modifier = Modifier.padding(horizontal = 16.dp).padding(top = 16.dp), lines = 4) }
        item(key = "artist") {
            Column(Modifier.padding(horizontal = 16.dp).padding(top = 12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Avatar(p.username, p.avatar_id, 36.dp, Modifier.clip(CircleShape).clickable { go("user/${Uri.encode(p.username)}") })
                    Column(Modifier.weight(1f).clickable { go("user/${Uri.encode(p.username)}") }) {
                        Txt(p.display_name, T.strong, lines = 1)
                        Txt(count(artist.followers, "follower"), T.small, C.mute, lines = 1)
                    }
                    if (!mine) {
                        SmallBtn(if (artist.followed) "Following" else "Follow", solid = !artist.followed, busy = followBusy) {
                            if (signedIn() && !followBusy) {
                                followBusy = true
                                attempt({ followBusy = false }) {
                                    act("/users/${Uri.encode(p.username)}/follow", method = "POST")
                                    reload()
                                }
                            }
                        }
                    }
                }
                if (artist.bio.isNotBlank()) Txt(artist.bio, T.small, C.soft, modifier = Modifier.padding(top = 8.dp), lines = 4)
                val facts = listOfNotNull(p.genre.takeIf { it.isNotBlank() }, p.bpm?.let { "${Math.round(it)} BPM" }, p.song_key?.takeIf { it.isNotBlank() }).joinToString(" · ")
                if (facts.isNotEmpty()) Txt(facts, T.body, C.soft, modifier = Modifier.padding(top = 12.dp))
                Txt("${ago(p.created_at)} · ${count(p.plays, "play")}", T.small, C.mute, modifier = Modifier.padding(top = 2.dp))
            }
        }
        val parentTitle = p.parentTitle
        if (parentTitle != null) {
            item(key = "parent") {
                val parentId = p.parent_id
                val line = "Remix of $parentTitle" + (p.parentBy?.let { " by $it" } ?: "")
                Box(
                    Modifier.padding(horizontal = 16.dp).padding(top = 6.dp).heightIn(min = 44.dp)
                        .clickable(enabled = parentId != null) { if (parentId != null) go("track/${Uri.encode(parentId)}") },
                    Alignment.CenterStart,
                ) { Txt(line, T.small, C.soft, lines = 2) }
            }
        }
        item(key = "wave") {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                PlayBtn(p, queue, 56.dp)
                Column(Modifier.weight(1f)) {
                    Wave(p, Modifier.fillMaxWidth().height(72.dp), queue, marks)
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { NowClock(p); Txt(clock(p.duration), T.mono, C.mute) }
                }
            }
        }
        item(key = "actions") {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    val likeLabel = (if (like.on) "Liked" else "Like") + if (like.n > 0) " ${like.n}" else ""
                    SmallBtn(likeLabel, icon = if (like.on) R.drawable.i_heart_fill else R.drawable.i_heart) { like.toggle(p) }
                    if (p.forkable) SmallBtn("Remix", icon = R.drawable.i_shuffle) { if (signedIn()) { Player.open = false; go("studio/remix/${Uri.encode(p.id)}") } }
                    SmallBtn("Share", icon = R.drawable.i_share_2) { share(p.title, "$SITE/track/${p.id}") }
                }
                IconBtn(R.drawable.i_ellipsis, "More", tint = C.mute) { menu = true }
            }
        }
        if (p.body.isNotBlank()) item(key = "body") { Txt(p.body, T.body, modifier = Modifier.padding(horizontal = 16.dp).padding(top = 16.dp)) }
        item(key = "comments-h") { Section(if (data.comments.isNotEmpty()) count(data.comments.size, "comment") else "Comments") }
        item(key = "comment-add") {
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (me != null) Avatar(me.username, me.avatar_id, 40.dp)
                    Field("", draft, { draft = it }, Modifier.weight(1f), hint = "Say something about this track", max = 1000)
                }
                TrackPin(id, timed) { timed = !timed }
                Row(Modifier.fillMaxWidth(), Arrangement.End) {
                    SmallBtn("Comment", solid = true, busy = sending, enabled = draft.isNotBlank()) {
                        if (draft.isBlank() || sending) return@SmallBtn
                        if (!signedIn()) return@SmallBtn
                        sending = true
                        val text = draft.trim()
                        val at = if (timed && Player.post?.id == id && Player.time > 0) Player.time else null
                        attempt({ sending = false }) {
                            act("/posts/${p.id}/comments", "body" to text, "at_sec" to at)
                            draft = ""
                            reload()
                        }
                    }
                }
            }
        }
        items(data.comments, key = { "c-" + it.id }) { c ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Avatar(c.username, c.avatar_id, 38.dp, Modifier.clip(CircleShape).clickable { go("user/${Uri.encode(c.username)}") })
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Txt(c.display_name, T.strong, modifier = Modifier.weight(1f, fill = false).clickable { go("user/${Uri.encode(c.username)}") }, lines = 1)
                        Txt("· ${ago(c.created_at)}", T.small, C.mute, lines = 1)
                    }
                    c.at_sec?.let { sec ->
                        Box(Modifier.heightIn(min = 44.dp).clip(Round8).clickable { Player.play(p, queue, sec) }, Alignment.CenterStart) {
                            Txt(clock(sec), T.mono, C.ink)
                        }
                    }
                    Txt(c.body, T.body)
                }
                IconBtn(R.drawable.i_ellipsis_vertical, "Comment options", size = 18.dp, tint = C.mute) { commentMenu = c }
            }
        }
        if (data.remixes.isNotEmpty()) {
            item(key = "remixes-h") { Section("Remixes") }
            items(data.remixes, key = { "r-" + it.id }) { r -> SongRow(r, data.remixes, onGone = { reload() }) }
        }
        if (data.theirs.isNotEmpty()) {
            item(key = "theirs-h") { Section("More from ${p.display_name}") }
            items(data.theirs, key = { "t-" + it.id }) { r -> SongRow(r, data.theirs, onGone = { reload() }) }
        }
        if (data.near.isNotEmpty()) {
            item(key = "near-h") { Section(if (p.genre.isNotBlank()) "More ${p.genre}" else "Similar songs") }
            items(data.near, key = { "n-" + it.id }) { r -> SongRow(r, data.near, onGone = { reload() }) }
        }
    }

    if (menu) Sheet("", { menu = false }) {
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Art(p, Modifier.size(52.dp).clip(RoundedCornerShape(6.dp)))
            Column(Modifier.weight(1f)) {
                Txt(p.title, T.strong, lines = 1)
                Txt(p.display_name, T.small, C.mute, lines = 1)
            }
        }
        Column {
            Line(if (like.on) "Unlike" else "Like", if (like.on) R.drawable.i_heart_fill else R.drawable.i_heart) { like.toggle(p); menu = false }
            if (p.forkable) Line("Remix in the studio", R.drawable.i_shuffle) { menu = false; if (signedIn()) { Player.open = false; go("studio/remix/${Uri.encode(p.id)}") } }
            Line("Go to ${p.display_name}", R.drawable.i_user) { menu = false; Player.open = false; go("user/${Uri.encode(p.username)}") }
            if (p.visibility != "private") Line("Share", R.drawable.i_share_2) { menu = false; share(p.title, "$SITE/track/${p.id}") }
            if (mine) Line("Edit", R.drawable.i_pencil) { menu = false; edit = true }
            if (!mine) Line("Report", R.drawable.i_flag) { menu = false; if (signedIn()) reportPost = true }
            if (mine || me?.admin == true) Line("Delete song", R.drawable.i_trash_2, bad = true) { menu = false; deleteSong = true }
        }
    }
    val cm = commentMenu
    if (cm != null) Sheet("", { commentMenu = null }) {
        val canDelete = me != null && (me.id == cm.user_id || me.id == p.user_id || me.admin)
        if (canDelete) Line("Delete", R.drawable.i_trash_2, bad = true) { commentMenu = null; deleteComment = cm }
        else Line("Report", R.drawable.i_flag) { commentMenu = null; if (signedIn()) reportComment = cm.id }
    }
    if (edit) EditSong(p, { edit = false }, { reload() })
    if (reportPost) ReportSheet("post", p.id, { reportPost = false })
    if (reportComment.isNotEmpty()) ReportSheet("comment", reportComment, { reportComment = "" })
    deleteComment?.let { c ->
        Confirm("Delete comment?", "This can't be undone", "Delete", onClose = { deleteComment = null }) {
            attempt {
                act("/comments/${Uri.encode(c.id)}", method = "DELETE")
                toast("Deleted")
                reload()
            }
        }
    }
    if (deleteSong) Confirm("Delete \"${p.title}\"?", "This can't be undone", "Delete", onClose = { deleteSong = false }) {
        attempt {
            act("/posts/${Uri.encode(p.id)}", method = "DELETE")
            if (Player.post?.id == p.id) Player.stop()
            toast("Deleted")
            onBack()
        }
    }
}

// ---- Album ----

private suspend fun loadAlbum(id: String): AlbumBox {
    val first = get<AlbumBox>("/albums/${Uri.encode(id)}?offset=0")
    var posts = first.posts
    var next = first.next
    var guard = 0
    while (next != null && guard++ < 200) {
        val r = get<AlbumBox>("/albums/${Uri.encode(id)}?offset=$next")
        posts = posts + r.posts.filter { p -> posts.none { it.id == p.id } }
        next = r.next
    }
    return first.copy(posts = posts, next = null)
}

@Composable fun AlbumScreen(id: String, onBack: () -> Unit) {
    val go = LocalGo.current
    val me = Session.me
    var version by remember { mutableIntStateOf(0) }
    var confirm by remember { mutableStateOf(false) }
    val l = rememberLoaded(id, version) { loadAlbum(id) }
    Column(Modifier.fillMaxSize()) {
        TopBar("", onBack)
        Box(Modifier.weight(1f)) {
            Show(l) { data ->
                val a = data.album
                val posts = data.posts
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                    item(key = "head") {
                        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Txt(a.title, T.title, lines = 4)
                            Box(Modifier.heightIn(min = 44.dp).clickable { go("user/${Uri.encode(a.username)}") }, Alignment.CenterStart) {
                                Txt("By ${a.display_name}", T.body, C.soft, lines = 1)
                            }
                            Txt("${count(posts.size, "track")} · ${clock(posts.sumOf { it.duration })}", T.small, C.mute)
                            if (a.about.isNotBlank()) Txt(a.about, T.body)
                            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                if (posts.isNotEmpty()) SmallBtn("Play all", solid = true) { Player.play(posts.first(), posts) }
                                if (me?.id == a.user_id) SmallBtn("Delete album") { confirm = true }
                            }
                        }
                    }
                    if (posts.isEmpty()) item(key = "empty") { Empty("No tracks here that you can hear") }
                    else items(posts, key = { "p-" + it.id }) { p -> SongRow(p, posts, onGone = { version++ }) }
                }
            }
        }
    }
    if (confirm) Confirm("Delete this album?", "The tracks stay on your profile", "Delete", onClose = { confirm = false }) {
        attempt {
            act("/albums/${Uri.encode(id)}", method = "DELETE")
            toast("Deleted")
            socialTick++
            onBack()
        }
    }
}

// ---- Profile ----

@Composable fun ProfileScreen(name: String, onBack: () -> Unit) {
    val go = LocalGo.current
    val ctx = LocalContext.current
    val me = Session.me
    var meta by remember(name) { mutableStateOf<ProfileBox?>(null) }
    val list = remember(name) {
        Paged<Post>({ it.id }) { offset ->
            val r = get<ProfileBox>("/users/${Uri.encode(name)}?offset=$offset")
            if (offset == 0) meta = r
            r.posts to r.next
        }
    }
    LaunchedEffect(list) { list.load() }
    var seenTick by remember(name) { mutableIntStateOf(socialTick) }
    LaunchedEffect(socialTick) { if (seenTick != socialTick) { seenTick = socialTick; list.reload() } }

    var menu by remember { mutableStateOf(false) }
    var reportId by remember { mutableStateOf("") }
    var confirmBlock by remember { mutableStateOf(false) }
    var albumSheet by remember { mutableStateOf(false) }
    var followBusy by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize()) {
        TopBar("", onBack)
        Box(Modifier.weight(1f)) {
            val box = meta
            val posts = list.items
            when {
                posts != null && box != null -> {
                    val u = box.user
                    val mine = me?.id == u.id
                    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                        item(key = "head") {
                            Column(Modifier.padding(horizontal = 16.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                                    Avatar(u.username, u.avatar_id, 88.dp)
                                    Column(Modifier.weight(1f)) {
                                        Txt(u.display_name, T.title, lines = 2)
                                        Txt("@${u.username}", T.body, C.mute, lines = 1)
                                    }
                                }
                                Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                                    Box(Modifier.height(44.dp).clickable { go("user/${Uri.encode(u.username)}/followers") }, Alignment.Center) {
                                        Txt(count(u.followers, "follower"), T.small, C.soft)
                                    }
                                    Box(Modifier.height(44.dp).clickable { go("user/${Uri.encode(u.username)}/following") }, Alignment.Center) {
                                        Txt("${"%,d".format(u.following)} following", T.small, C.soft)
                                    }
                                    Txt(count(u.plays, "play"), T.small, C.mute)
                                }
                                if (u.bio.isNotBlank()) Txt(u.bio, T.body, modifier = Modifier.padding(bottom = 10.dp))
                                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        if (mine) {
                                            SmallBtn("Edit profile") { go("settings") }
                                            SmallBtn("New album") { albumSheet = true }
                                        } else {
                                            SmallBtn(if (u.followed) "Following" else "Follow", solid = !u.followed, busy = followBusy) {
                                                if (signedIn() && !followBusy) {
                                                    followBusy = true
                                                    attempt({ followBusy = false }) {
                                                        act("/users/${Uri.encode(u.username)}/follow", method = "POST")
                                                        socialTick++
                                                    }
                                                }
                                            }
                                            SmallBtn("Message") { if (signedIn()) go("messages/${Uri.encode(u.username)}") }
                                            if (u.tip_url.startsWith("https://")) SmallBtn("Send a tip") { openUrl(ctx, u.tip_url) }
                                        }
                                    }
                                    if (!mine) IconBtn(R.drawable.i_ellipsis, "More") { menu = true }
                                }
                            }
                        }
                        item(key = "tracks-h") { Section("Tracks") }
                        if (posts.isEmpty()) {
                            item(key = "tracks-empty") {
                                Empty("No tracks yet") { if (mine) SmallBtn("Make one", solid = true) { go("studio/new") } }
                            }
                        } else {
                            items(posts, key = { "p-" + it.id }) { p -> SongRow(p, list.items ?: listOf(p), onGone = { list.reload() }) }
                            if (list.next != null) item(key = "tracks-more") { MoreButton(list) }
                        }
                        if (box.albums.isNotEmpty()) {
                            item(key = "albums-h") { Section("Albums") }
                            items(box.albums, key = { "a-" + it.id }) { a ->
                                Row(Modifier.fillMaxWidth().clickable { go("album/${Uri.encode(a.id)}") }.heightIn(min = 60.dp).padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                                    Box(Modifier.size(44.dp).clip(Round8).background(C.raise), Alignment.Center) { Ico(R.drawable.i_disc_3, null, 22.dp, C.soft) }
                                    Column(Modifier.weight(1f)) {
                                        Txt(a.title, T.strong, lines = 1)
                                        Txt(count(a.tracks, "track"), T.small, C.mute, lines = 1)
                                    }
                                }
                            }
                        }
                        if (box.groups.isNotEmpty()) {
                            item(key = "groups-h") { Section("Groups") }
                            items(box.groups, key = { "g-" + it.slug }) { g ->
                                Row(Modifier.fillMaxWidth().clickable { go("group/${Uri.encode(g.slug)}") }.heightIn(min = 52.dp).padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                                    Ico(R.drawable.i_users, null, 20.dp, C.soft)
                                    Txt(g.name, T.strong, modifier = Modifier.weight(1f), lines = 1)
                                    Ico(R.drawable.i_chevron_right, null, 18.dp, C.mute)
                                }
                            }
                        }
                    }
                }
                list.error.isNotEmpty() -> Empty(list.error) { Btn("Try again") { list.reload() } }
                else -> Loading()
            }
        }
    }

    val u = meta?.user
    if (menu && u != null) Sheet("", { menu = false }) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Avatar(u.username, u.avatar_id, 44.dp)
            Column(Modifier.weight(1f)) {
                Txt(u.display_name, T.strong, lines = 1)
                Txt("@${u.username}", T.small, C.mute, lines = 1)
            }
        }
        Column {
            if (u.blocked) Line("Unblock", R.drawable.i_ban) {
                menu = false
                attempt { act("/users/${Uri.encode(u.username)}/block", method = "POST"); socialTick++ }
            } else Line("Block", R.drawable.i_ban, bad = true) { menu = false; confirmBlock = true }
            Line("Report", R.drawable.i_flag) { menu = false; if (signedIn()) reportId = u.id }
        }
    }
    if (confirmBlock && u != null) Confirm("Block @${u.username}?", "They won't be able to follow or message you", "Block", onClose = { confirmBlock = false }) {
        attempt {
            act("/users/${Uri.encode(u.username)}/block", method = "POST")
            socialTick++
        }
    }
    if (reportId.isNotEmpty()) ReportSheet("user", reportId, { reportId = "" })
    if (albumSheet) AlbumSheet(name, { albumSheet = false }) { id ->
        albumSheet = false
        socialTick++
        go("album/${Uri.encode(id)}")
    }
}

@Composable private fun AlbumSheet(name: String, onClose: () -> Unit, onCreated: (String) -> Unit) {
    val posts = rememberLoaded(name, "album-posts") { loadAllUserPosts(name) }
    var title by remember { mutableStateOf("") }
    var about by remember { mutableStateOf("") }
    val picked = remember { mutableStateListOf<String>() }
    var busy by remember { mutableStateOf(false) }
    Sheet("New album", onClose) {
        Field("Title", title, { title = it }, max = 100, caps = true)
        Field("About", about, { about = it }, lines = 3, max = 1000, caps = true)
        Show(posts) { all ->
            if (all.isEmpty()) Txt("Post a track first", T.body, C.mute)
            else Column {
                all.forEach { p ->
                    val on = p.id in picked
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 44.dp).clickable { if (on) picked.remove(p.id) else picked.add(p.id) }.padding(vertical = 4.dp),
                        Arrangement.spacedBy(10.dp), Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(20.dp).clip(RoundedCornerShape(4.dp)).background(if (on) C.solid else C.raise), Alignment.Center) {
                            if (on) Ico(R.drawable.i_check, null, 16.dp, C.onSolid)
                        }
                        Txt(p.title, T.body, lines = 1)
                    }
                }
            }
        }
        Btn("Create album", Modifier.fillMaxWidth(), solid = true, busy = busy, enabled = title.isNotBlank() && picked.isNotEmpty()) {
            if (busy) return@Btn
            busy = true
            val t = title.trim()
            val a = about.trim()
            val ids = picked.toList()
            attempt({ busy = false }) {
                val r = send<IdBox>("/albums", "title" to t, "about" to a, "posts" to ids)
                toast("Album created")
                onCreated(r.id)
            }
        }
    }
}

// ---- Followers and following ----

@Composable fun FollowScreen(name: String, kind: String, onBack: () -> Unit) {
    val go = LocalGo.current
    val followers = kind == "followers"
    var busyId by remember { mutableStateOf("") }
    val list = remember(name, kind) {
        Paged<Person>({ it.id }) { offset ->
            get<FollowPage>("/users/${Uri.encode(name)}/${if (followers) "followers" else "following"}?offset=$offset").let { it.people to it.next }
        }
    }
    LaunchedEffect(list) { list.load() }
    Column(Modifier.fillMaxSize()) {
        TopBar(if (followers) "Followers" else "Following", onBack)
        Box(Modifier.weight(1f)) {
            val people = list.items
            when {
                people != null -> {
                    if (people.isEmpty()) Empty(if (followers) "No followers yet" else "Not following anyone yet")
                    else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                        items(people, key = { it.id }) { p ->
                            PersonRow(p, onOpen = { go("user/${Uri.encode(p.username)}") }) {
                                if (Session.me?.id != p.id) {
                                    SmallBtn(if (p.followed) "Following" else "Follow", solid = !p.followed, busy = busyId == p.id) {
                                        if (signedIn() && busyId.isEmpty()) {
                                            busyId = p.id
                                            attempt({ busyId = "" }) {
                                                act("/users/${Uri.encode(p.username)}/follow", method = "POST")
                                                socialTick++
                                                list.reload()
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if (list.next != null) item(key = "more") { MoreButton(list) }
                    }
                }
                list.error.isNotEmpty() -> Empty(list.error) { Btn("Try again") { list.reload() } }
                else -> Loading()
            }
        }
    }
}
